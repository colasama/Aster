use aster_eval::{
    EffectContext, EvaluatedSceneLayer, FramePlanRequest, PreparedEffect, SceneProject,
};
use aster_render_ir::{AntiAliasing, Extent2d};
use aster_types::editor::{Field, Project};
use serde_json::json;
use std::error::Error;

type TestResult<T = ()> = Result<T, Box<dyn Error>>;

struct Scene {
    project: SceneProject,
    root: String,
}

impl Scene {
    fn nested(edit: impl FnOnce(&mut Project) -> TestResult) -> TestResult<Self> {
        let mut project: Project = serde_json::from_str(include_str!(
            "../../../examples/projects/minimal-golden.aster.json"
        ))?;
        let root = project.active_composition_id.clone();
        let outer = &mut project.compositions[0];
        outer.layers.truncate(1);
        let mut inner = outer.clone();
        inner.id = "child".into();
        inner.layers[0].id = "source".into();
        outer.layers[0].kind = "precomposition".into();
        outer.layers[0].source_composition_id = Field::Value(inner.id.clone());
        project.compositions.push(inner);
        edit(&mut project)?;
        Ok(Self {
            project: SceneProject::compile(
                project,
                &Default::default(),
                &Default::default(),
                &Default::default(),
            )?,
            root,
        })
    }

    fn sample(&self, time: f64) -> TestResult<(EvaluatedSceneLayer, Vec<f32>)> {
        let size = Extent2d {
            width: 160,
            height: 90,
        };
        let request = FramePlanRequest {
            snapshot_scope: "temporal".into(),
            project_revision: 0,
            composition_id: self.root.clone(),
            time,
            target: size,
            render_target: size,
            anti_aliasing: AntiAliasing::Off,
            shadows_enabled: false,
        };
        let header = request.header(self.project.composition(&self.root)?)?;
        let mut layers = self.project.evaluate(&self.root, time)?;
        let effects = self
            .project
            .plan_effects(header, &layers, EffectContext::Root, 1)?;
        let PreparedEffect::Ready { prepared, .. } = &effects[0].prepared else {
            return Err("missing temporal effect program".into());
        };
        // A layer plan stores 24 uniform floats, then 16 floats per operation.
        let values = prepared.program.blobs[0]
            .as_chunks::<4>()
            .0
            .iter()
            .map(|bytes| f32::from_le_bytes(*bytes))
            .collect();
        Ok((layers.remove(0), values))
    }
}

#[test]
fn trajectories_follow_curved_source_motion_in_flattened_render_pixels() -> TestResult {
    let scene = Scene::nested(|project| {
        let wrapper = &mut project.compositions[0].layers[0];
        wrapper.transform.scale[0] = serde_json::from_value(json!({"mode":"static","value":50}))?;
        wrapper.transform.scale[1] = serde_json::from_value(json!({"mode":"static","value":150}))?;
        wrapper.transform.rotation[2] =
            serde_json::from_value(json!({"mode":"static","value":90}))?;
        let source = &mut project.compositions[1].layers[0];
        source.expressions = Field::Value(serde_json::from_value(json!({
            "position.0": "64 * time * time", "position.1": "32 * time"
        }))?);
        source.effects = serde_json::from_value(json!([
            {"id":"echo","type":"echo","name":"Echo","enabled":true,
             "parameters":{"echoTime":0.25,"echoes":3}},
            {"id":"trail","type":"motion-trails","name":"Trail","enabled":true,
             "parameters":{"duration":0.75}}
        ]))?;
        Ok(())
    })?;
    let (layer, values) = scene.sample(1.0)?;
    assert_eq!(layer.layer_id, "source");
    // The wrapper maps (dx, dy) to (-1.5dy, 0.5dx), then preview halves both axes.
    let echo = &values[24..40];
    let trail = &values[40..56];
    assert_eq!(&echo[5..11], &[-6., 9., -12., 20., -18., 33.]);
    assert_eq!(&trail[5..11], &[6., -7., 12., -12., 18., -15.]);
    Ok(())
}

#[test]
fn shutter_uses_source_frame_duration_and_resamples_animation_at_both_ends() -> TestResult {
    let scene = Scene::nested(|project| {
        let child = &mut project.compositions[1];
        child.frame_rate.numerator = 24000.into();
        child.frame_rate.denominator = 1001.into();
        child.layers[0].effects = serde_json::from_value(json!([
            {"id":"moving","type":"transform","name":"Moving","enabled":true,
             "parameters":{"shutter":180},
             "parameterKeyframes":{"positionX":[
                 {"id":"a","time":0,"value":0,"interpolation":"linear"},
                 {"id":"b","time":2,"value":1920,"interpolation":"linear"}
             ]}},
            {"id":"still","type":"transform","name":"Still","enabled":true,
             "parameters":{"shutter":360,"rotation":24,"positionX":7}},
            {"id":"closed","type":"transform","name":"Closed","enabled":true,
             "parameters":{"shutter":0},"parameterExpressions":{"positionX":"100 * time"}}
        ]))?;
        Ok(())
    })?;
    let (_, values) = scene.sample(0.75)?;
    assert_eq!(values[25], 360.0);
    // Inverse transforms reverse the velocity. A 180° shutter spans half a source frame.
    let half_displacement = -960.0 * 0.5 * 0.25 * 1001.0 / 24000.0;
    assert!((values[24 + 10] - half_displacement).abs() < 1e-5);
    assert_eq!(values[48..52], [0.; 4]);
    assert_eq!(values[64..68], [0.; 4]);
    Ok(())
}

#[test]
fn fractional_posterize_holds_nested_content_and_shader_time_without_requantizing() -> TestResult {
    let scene = Scene::nested(|project| {
        let wrapper = &mut project.compositions[0].layers[0];
        wrapper.time_offset = Field::Value(1.into());
        wrapper.time_stretch = Field::Value(2.into());
        wrapper.expressions =
            Field::Value(serde_json::from_value(json!({"position.0":"time * 100"}))?);
        wrapper.effects = serde_json::from_value(json!([
            {"id":"freeze","name":"Freeze","type":"posterize-time","enabled":true,
             "parameters":{"frameRate":29.97}},
            {"id":"animated","name":"Animated","type":"transform","enabled":true,
             "parameters":{},"parameterExpressions":{"rotation":"360 * time"}}
        ]))?;
        Ok(())
    })?;
    let held = 1.0 / 29.97;
    let (layer, values) = scene.sample(0.04)?;
    let (next, other) = scene.sample(0.06)?;
    assert_eq!(layer.local_time, held);
    assert_eq!(layer.transform.position[0], held * 100.0);
    assert_eq!(layer.transform, next.transform);
    assert_eq!(
        layer.precomposition_surface.ok_or("surface")?.time,
        1.0 + held / 2.0
    );
    assert_eq!(values, other);
    assert_eq!(values[2], held as f32);
    // Repeating floor(time * rate) at this boundary in f32 would produce frame zero.
    assert_eq!(&values[24..28], &[30., 29.97, 1., held as f32]);
    assert!((values[40 + 4] - (held * std::f64::consts::TAU) as f32).abs() < 1e-6);
    assert_eq!(scene.sample(0.07)?.0.local_time, 2.0 * held);
    assert_eq!(scene.sample(0.04)?.1, values);
    Ok(())
}
