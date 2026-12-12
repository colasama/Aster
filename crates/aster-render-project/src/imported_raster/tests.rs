use super::*;
use aster_project::ProjectMediaCatalog;
use flate2::{Compression, write::ZlibEncoder};
use std::io::Write;

struct Fixture;

impl Fixture {
    fn psd_binding() -> Result<ProjectMediaBinding, Error> {
        let catalog = ProjectMediaCatalog::from_slice(br#"{
          "sources":[{"id":"s","name":"Art","kind":"psd","mimeType":"image/vnd.adobe.photoshop","contentIdentity":"doc:composition:layer-9-2","interpretation":{"alpha":"straight","colorSpace":"srgb"},"width":2,"height":1,"layerCount":2}],
          "mediaImports":{"version":1,"entries":[{"sourceId":"s","kind":"psd","contentIdentity":"doc:composition:layer-9-2","payloadId":"file","documentIdentity":"doc","importMode":"composition","layerKey":"layer-9-2"}],"payloads":[{"id":"file","kind":"psd","documentIdentity":"doc","storage":{"kind":"relative","relativePath":"art.psd","byteIdentity":"doc"}}]}}
        "#,&Default::default())?;
        Ok(catalog.bind("s")?)
    }

    fn psd_header(channels: u16, depth: u16, mode: u16) -> Vec<u8> {
        let mut bytes = b"8BPS\0\x01".to_vec();
        bytes.extend([0; 6]);
        bytes.extend(channels.to_be_bytes());
        bytes.extend(1_u32.to_be_bytes());
        bytes.extend(2_u32.to_be_bytes());
        bytes.extend(depth.to_be_bytes());
        bytes.extend(mode.to_be_bytes());
        bytes.extend([0; 8]);
        bytes
    }

    fn layered() -> Vec<u8> {
        let mut bytes = Self::psd_header(1, 8, 1);
        let mut rows = 2_i16.to_be_bytes().to_vec();
        for _ in 0..2 {
            for coord in [0_i32, -1, 1, 2] {
                rows.extend(coord.to_be_bytes());
            }
            rows.extend(1_u16.to_be_bytes());
            rows.extend(0_i16.to_be_bytes());
            rows.extend(8_u32.to_be_bytes());
            rows.extend(b"8BIMnorm");
            rows.extend([255, 0, 0, 0]);
            rows.extend(28_u32.to_be_bytes());
            rows.extend([0; 12]);
            rows.extend(b"8BIMlyid");
            rows.extend(4_u32.to_be_bytes());
            rows.extend(9_u32.to_be_bytes());
        }
        rows.extend([0, 1, 0, 4, 2, 1, 2, 3, 0, 1, 0, 4, 2, 4, 5, 6]);
        bytes.extend((rows.len() as u32 + 4).to_be_bytes());
        bytes.extend((rows.len() as u32).to_be_bytes());
        bytes.extend(rows);
        bytes
    }
}

#[test]
fn duplicate_ids_use_import_order_and_packbits_crops_only_drawable_pixels() -> Result<(), Error> {
    let bytes = Fixture::layered();
    let binding = Fixture::psd_binding()?;
    let entry = binding
        .entry
        .as_ref()
        .ok_or_else(|| Error::Invalid("entry".into()))?;
    let doc = Psd::parse(bytes.clone())?;
    let region = doc.select(&binding)?;
    assert_eq!(region.crop, [1, 0, 2, 1]);
    assert_eq!(
        doc.decode(entry, region, &Default::default())?,
        [5, 5, 5, 255, 6, 6, 6, 255]
    );
    let mut oversized = bytes.clone();
    let control = oversized.len() - 4;
    oversized[control] = 3;
    assert!(
        Psd::parse(oversized)?
            .decode(entry, region, &Default::default())
            .is_err()
    );
    for end in 0..bytes.len() {
        assert!(Psd::parse(bytes[..end].to_owned()).is_err());
    }
    Ok(())
}

#[test]
fn composite_16bit_prediction_resets_for_each_plane_and_checks_length() -> Result<(), Error> {
    let mut binding = Fixture::psd_binding()?;
    let entry = binding
        .entry
        .as_mut()
        .ok_or_else(|| Error::Invalid("entry".into()))?;
    entry.import_mode = Some("merged".into());
    entry.layer_key = Some("merged".into());
    std::sync::Arc::make_mut(&mut binding.source).layer_count =
        aster_types::editor::Field::Value(0.into());
    for extra in [false, true] {
        let mut bytes = Fixture::psd_header(4, 16, 3);
        bytes.extend([0; 4]);
        bytes.extend(3_u16.to_be_bytes());
        let mut zip = ZlibEncoder::new(Vec::new(), Compression::fast());
        zip.write_all(&[
            0x10, 255, 0, 1, 0x80, 0, 0x81, 0, 0x42, 1, 0, 0, 0x80, 0, 0x7f, 0,
        ])?;
        if extra {
            zip.write_all(&[0])?;
        }
        bytes.extend(zip.finish()?);
        let truncated = Psd::parse(bytes[..bytes.len() - 1].to_vec())?;
        let psd = Psd::parse(bytes)?;
        let region = psd.select(&binding)?;
        let entry = binding
            .entry
            .as_ref()
            .ok_or_else(|| Error::Invalid("entry".into()))?;
        assert!(
            truncated
                .decode(entry, region, &Default::default())
                .is_err()
        );
        let pixels = psd.decode(entry, region, &Default::default());
        if extra {
            assert!(pixels.is_err());
        } else {
            assert_eq!(pixels?, [0x10, 0x80, 0x42, 0x80, 0x11, 1, 0x42, 255]);
        }
    }
    Ok(())
}

#[test]
fn svg_seals_references_and_preserves_viewport_and_straight_alpha() -> Result<(), Error> {
    let catalog = ProjectMediaCatalog::from_slice(br#"{
          "sources":[{"id":"s","name":"Art","kind":"svg","mimeType":"image/svg+xml","contentIdentity":"doc","interpretation":{"alpha":"straight","colorSpace":"srgb"},"width":2,"height":1}],
          "mediaImports":{"version":1,"entries":[{"sourceId":"s","kind":"svg","contentIdentity":"doc","payloadId":"file"}],"payloads":[{"id":"file","kind":"svg","contentIdentity":"doc","width":2,"height":1,"storage":{"kind":"relative","relativePath":"art.svg","byteIdentity":"doc"}}]}}
        "#,&Default::default())?;
    let binding = catalog.bind("s")?;
    let svg = Svg::default();
    let source =
        r#"<svg width="2" height="1"><rect width="2" height="1" fill="red" opacity=".5"/></svg>"#;
    let pixels = svg.render(source, &binding, [4, 4], 16)?;
    assert_eq!(&pixels[..4], &[0, 0, 0, 0]);
    assert_eq!(&pixels[16..20], &[255, 0, 0, 128]);
    for bad in [
        r#"<svg width="1" height="1"/>"#,
        r#"<svg viewBox="0 0 2 1"><image href="file:///untrusted.png"/></svg>"#,
        r#"<svg viewBox="0 0 2 1"><script/></svg>"#,
        r#"<svg viewBox="0 0 2 1"><style>path{fill:url(https://untrusted)}</style></svg>"#,
        r#"<!DOCTYPE svg [<!ENTITY a SYSTEM "file:///untrusted">]><svg viewBox="0 0 2 1">&a;</svg>"#,
        r#"<svg viewBox="0 0 2 1"><image href="data:image/svg+xml,%3Csvg%20xmlns='http://www.w3.org/2000/svg'%3E%3Cimage%20href='file:///x'/%3E%3C/svg%3E"/></svg>"#,
    ] {
        assert!(svg.render(bad, &binding, [4, 4], 16).is_err(), "{bad}");
    }
    Ok(())
}

#[test]
fn queue_rgba_verifies_its_own_payload_and_bounds_the_selected_crop() -> Result<(), Error> {
    let raw = br#"{
        "sources":[{"id":"s","name":"Art","kind":"psd","mimeType":"image/vnd.adobe.photoshop","contentIdentity":"doc:composition:layer-9-2","interpretation":{"alpha":"straight","colorSpace":"srgb"},"width":2,"height":1,"layerCount":2}],
        "mediaImports":{"version":1,"entries":[{"sourceId":"s","kind":"psd","contentIdentity":"doc:composition:layer-9-2","payloadId":"file","documentIdentity":"doc","importMode":"composition","layerKey":"layer-9-2"}],"payloads":[{"id":"file","kind":"psd","documentIdentity":"doc","storage":{"kind":"inline","data":"AAECAwQFBgcICQoL","byteIdentity":"fnv64:4a5099595692ff3d:12"},"rgba":{"decodedWidth":3,"decodedHeight":1,"crop":[1,0,2,1],"byteIdentity":"fnv64:4a5099595692ff3d:12"}}]}}
    "#;
    let mut reader = MediaSourceReader::new(std::path::Path::new("."), Default::default())?;
    let binding = ProjectMediaCatalog::from_slice(raw, &Default::default())?.bind("s")?;
    let bytes = binding.read(&mut reader, None, 12)?.bytes;
    let mut region = Payload::Rgba(bytes.clone()).region(&binding, None)?;
    assert_eq!(region.copy_rgba(&bytes)?, &bytes[4..]);
    region.crop[0] = u32::MAX;
    assert!(region.copy_rgba(&bytes).is_err());
    let mut forged: serde_json::Value = serde_json::from_slice(raw)?;
    forged["mediaImports"]["payloads"][0]["rgba"]["byteIdentity"] = "doc".into();
    let forged =
        ProjectMediaCatalog::from_slice(&serde_json::to_vec(&forged)?, &Default::default())?
            .bind("s")?;
    assert!(forged.read(&mut reader, None, 12).is_err());
    Ok(())
}
