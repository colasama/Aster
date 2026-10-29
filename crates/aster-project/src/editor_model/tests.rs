use std::fs;

use aster_types::editor::Project;
use serde_json::Value;
use uuid::Uuid;

use crate::ProjectBundle;

#[test]
fn typed_editor_persistence_preserves_fields_and_rejects_future_versions_atomically()
-> Result<(), Box<dyn std::error::Error>> {
    let directory = std::env::temp_dir().join(format!("aster-editor-model-{}", Uuid::new_v4()));
    let mut source: Value = serde_json::from_str(include_str!(
        "../../../../examples/projects/minimal-golden.aster.json"
    ))?;
    source["schemaVersion"] = Value::from(10);
    source["vendorExtension"] = serde_json::from_str(r#"{"presentNull":null,"track":[1,2.5]}"#)?;
    let mut model: Project = serde_json::from_value(source.clone())?;
    let bundle = ProjectBundle::at(&directory);
    bundle.save_editor_model(&model)?;
    assert_eq!(bundle.load_editor_model()?, model);
    assert_eq!(bundle.load_editor()?, source);
    let before = fs::read(directory.join("project.json"))?;
    model.schema_version = 11;
    assert!(bundle.save_editor_model(&model).is_err());
    assert_eq!(fs::read(directory.join("project.json"))?, before);
    fs::remove_dir_all(directory)?;
    Ok(())
}
