use aster_eval::{EvaluationLimits, ExpressionLimits, SceneLimits, SceneProject};
use aster_types::editor::{Field, Project};
use std::{error::Error, fs, path::PathBuf};

#[test]
fn native_scene_budgets_cycles_and_cloner_instances_are_bounded() -> Result<(), Box<dyn Error>> {
    let path = PathBuf::from(env!("CARGO_MANIFEST_DIR"))
        .join("../../examples/projects/minimal-golden.aster.json");
    let mut project: Project = serde_json::from_slice(&fs::read(path)?)?;
    let limits = SceneLimits::default();
    let evaluation = EvaluationLimits::default();
    let expressions = ExpressionLimits::default();
    assert!(
        SceneProject::compile(
            project.clone(),
            &SceneLimits {
                max_project_layers: 0,
                ..limits.clone()
            },
            &evaluation,
            &expressions
        )
        .is_err()
    );
    let scene = SceneProject::compile(project.clone(), &limits, &evaluation, &expressions)?;
    assert!(scene.evaluate("absent-composition", 0.).is_err());
    assert!(
        scene
            .evaluate(&project.active_composition_id, f64::NAN)
            .is_err()
    );
    assert!(
        scene
            .world_transform(&project.active_composition_id, "absent-layer", 0.)
            .is_err()
    );
    let id = project.compositions[0].id.clone();
    project.compositions[0].layers.truncate(1);
    let layer = &mut project.compositions[0].layers[0];
    layer.kind = "precomposition".into();
    layer.source_composition_id = Field::Value(id.clone());
    layer.three_dimensional = false;
    layer.effects.clear();
    let cyclic = SceneProject::compile(project.clone(), &limits, &evaluation, &expressions)?;
    assert!(cyclic.evaluate(&id, 0.)?.is_empty());
    let limited = SceneProject::compile(
        project.clone(),
        &SceneLimits {
            max_composition_depth: 0,
            ..limits.clone()
        },
        &evaluation,
        &expressions,
    )?;
    assert!(limited.evaluate(&id, 0.).is_err());
    let layer = &mut project.compositions[0].layers[0];
    layer.kind = "shape".into();
    assert!(serde_json::from_str::<aster_types::editor::Cloner>("{}").is_err());
    layer.cloner = Field::Value(serde_json::from_str(
        r#"{"distribution":{"kind":"grid","count":[2,1,1],"spacing":[20,0,0]},"effectors":[]}"#,
    )?);
    let cloner = SceneProject::compile(project.clone(), &limits, &evaluation, &expressions)?;
    let instances = cloner.evaluate(&id, 0.)?;
    assert_eq!(instances.len(), 2);
    assert_ne!(instances[0].instance_id, instances[1].instance_id);
    assert_eq!(
        instances[0].resource_instance_id,
        instances[1].resource_instance_id
    );
    assert_eq!(instances[0].selection_id, instances[1].selection_id);
    assert!(
        SceneProject::compile(
            project,
            &SceneLimits {
                cloners: aster_eval::ClonerLimits {
                    max_cloner_instances: 1,
                    ..Default::default()
                },
                ..limits
            },
            &evaluation,
            &expressions
        )
        .is_err()
    );
    Ok(())
}

#[test]
fn selection_shares_posterized_time_parent_transform_and_half_open_visibility()
-> Result<(), Box<dyn Error>> {
    let mut project: Project = serde_json::from_str(include_str!(
        "../../../examples/projects/minimal-golden.aster.json"
    ))?;
    let composition = &mut project.compositions[0];
    let root = composition.id.clone();
    composition.layers.truncate(1);
    let mut child = composition.layers[0].clone();
    child.id = "child".into();
    child.parent_id = Field::Value(composition.layers[0].id.clone());
    child.solo = true;
    child.locked = false;
    child.effects = serde_json::from_str(
        r#"[{"id":"hold","type":"posterize-time","name":"Hold","enabled":true,"parameters":{"frameRate":2}}]"#,
    )?;
    child.expressions = Field::Value([("position.0".into(), "time * 20".into())].into());
    child.time_offset = Field::Value(1.into());
    composition.layers.push(child);
    let scene = SceneProject::compile(
        project,
        &Default::default(),
        &Default::default(),
        &Default::default(),
    )?;
    let ids = ["child".into(), "stale".into()];
    let query = scene.query(&root, 0.97, &ids, true, true)?;
    assert_eq!(
        query.instances.as_deref().ok_or("missing instances")?[0].instance_id,
        "root/child"
    );
    assert_eq!(
        query.pick_boxes.as_deref().ok_or("missing boxes")?[0].id,
        "child"
    );
    assert_eq!(query.visible_layer_ids, ["child"]);
    assert_eq!(query.geometry.len(), 1);
    let sample = &query.geometry[0];
    assert_eq!(sample.local_time, 0.5);
    assert_eq!(sample.source_time, 1.5);
    assert_eq!(sample.transform, scene.evaluate(&root, 0.97)?[0].transform);
    assert_eq!(sample.corners[0], [10., 90.]);
    assert!(!scene.query(&root, 2., &ids, false, false)?.geometry[0].visible);
    assert!(scene.query(&root, 0., &ids, false, false)?.geometry[0].visible);
    Ok(())
}

#[test]
fn layer_transaction_checks_the_entire_parent_graph_and_rolls_back_on_admission_failure()
-> Result<(), Box<dyn Error>> {
    use aster_eval::{EvaluationError, LayerOrder, LayerReplacement};
    use aster_types::editor::Layer;
    let bytes = include_bytes!("../../../examples/projects/minimal-golden.aster.json");
    let mut scene = SceneProject::compile_document(
        bytes,
        &Default::default(),
        &Default::default(),
        &Default::default(),
    )?;
    let source: Project = serde_json::from_slice(bytes)?;
    let composition = &source.compositions[0];
    let root = &composition.id;
    let mut a = composition.layers[0].clone();
    let mut b = composition.layers[1].clone();
    let replace = |layer: &Layer| -> Result<LayerReplacement, serde_json::Error> {
        Ok(LayerReplacement {
            composition_id: root.clone(),
            id: layer.id.clone(),
            layer: serde_json::value::to_raw_value(layer)?,
        })
    };
    let accept = |_: &SceneProject, _: &std::collections::BTreeSet<(String, String)>| {
        Ok::<_, EvaluationError>(())
    };
    a.parent_id = Field::Value(b.id.clone());
    b.parent_id = Field::Value(a.id.clone());
    assert!(
        scene
            .apply_layer_changes(
                vec![replace(&a)?, replace(&b)?],
                vec![],
                bytes.len(),
                accept
            )
            .is_err()
    );
    b.parent_id = Field::Absent;
    a.visible = false;
    assert!(
        scene
            .apply_layer_changes(
                vec![replace(&a)?],
                vec![],
                bytes.len(),
                |_, _| Err::<(), _>(EvaluationError::InvalidTime)
            )
            .is_err()
    );
    assert_eq!(scene.layer(root, &a.id)?, &composition.layers[0]);
    assert!(
        scene
            .apply_layer_changes(vec![replace(&a)?], vec![], 1, accept)
            .is_err()
    );
    scene.apply_layer_changes(
        vec![replace(&a)?, replace(&b)?],
        vec![],
        bytes.len(),
        accept,
    )?;
    assert_eq!(scene.layer(root, &a.id)?, &a);
    let mut updated = source.clone();
    updated.compositions[0].layers[0] = a.clone();
    updated.compositions[0].layers[1] = b;
    let compiled = SceneProject::compile(
        updated,
        &Default::default(),
        &Default::default(),
        &Default::default(),
    )?;
    for time in [1.75, 0., 0.125] {
        assert_eq!(
            scene.world_transform(root, &a.id, time)?,
            compiled.world_transform(root, &a.id, time)?
        );
        assert_eq!(
            scene.visible_layer_ids(root, time)?,
            compiled.visible_layer_ids(root, time)?
        );
    }
    let before = scene.composition(root)?.layers.clone();
    let order = |ids| {
        vec![LayerOrder {
            composition_id: root.clone(),
            ids,
        }]
    };
    let orphan = vec![a.id.clone()];
    assert!(
        scene
            .apply_layer_changes(vec![], order(orphan), bytes.len(), accept)
            .is_err()
    );
    assert_eq!(scene.composition(root)?.layers, before);
    let mut inserted = a.clone();
    inserted.id = "inserted".into();
    inserted.visible = true;
    let reordered = vec![before[1].id.clone(), inserted.id.clone(), a.id.clone()];
    scene.apply_layer_changes(
        vec![replace(&inserted)?],
        order(reordered),
        bytes.len() * 2,
        accept,
    )?;
    assert_eq!(scene.composition(root)?.layers[1], inserted);
    assert_eq!(
        scene.world_transform(root, &a.id, 0.)?,
        scene.world_transform(root, &inserted.id, 0.)?
    );
    Ok(())
}
