use super::Error;
use aster_project::{ProjectMediaBinding, ProjectMediaPayload};
use resvg::{
    tiny_skia,
    usvg::{
        self,
        roxmltree::{Document, ParsingOptions},
    },
};
use std::sync::{
    Arc, Mutex, OnceLock,
    atomic::{AtomicBool, AtomicU64, Ordering::Relaxed},
};

#[derive(Default)]
pub(super) struct Svg {
    fonts: OnceLock<Arc<usvg::FontdbResolver>>,
}

impl Svg {
    /// The resolver builds its own font database on the first SVG text run.
    /// Same-generation snapshots share that lazy index. A session keeps its own lease.
    fn resolver(&self) -> &usvg::FontdbResolver {
        static RESOLVER: Mutex<Option<(u64, Arc<usvg::FontdbResolver>)>> = Mutex::new(None);
        self.fonts.get_or_init(|| {
            let mut current = RESOLVER.lock().unwrap_or_else(|error| error.into_inner());
            let generation = aster_text::FontCatalog::platform_generation();
            if let Some((key, fonts)) = current.as_ref()
                && *key == generation
            {
                return Arc::clone(fonts);
            }
            let next = Arc::new(usvg::FontdbResolver::system());
            *current = Some((generation, Arc::clone(&next)));
            next
        })
    }

    fn document(markup: &str) -> Result<Document<'_>, Error> {
        let xml = Document::parse_with_options(
            markup,
            ParsingOptions {
                nodes_limit: 300_000,
                ..Default::default()
            },
        )
        .map_err(|e| Error::Invalid(format!("invalid SVG: {e}")))?;
        let root = xml.root_element().tag_name();
        if root.name() != "svg"
            || root
                .namespace()
                .is_some_and(|ns| ns != "http://www.w3.org/2000/svg")
        {
            return Err(Error::Invalid("invalid SVG root".into()));
        }
        for (index, node) in xml
            .descendants()
            .filter(|node| node.is_element())
            .enumerate()
        {
            if index >= 100_000
                || (node.tag_name().name().eq_ignore_ascii_case("style")
                    && !Self::safe_css(node.text().unwrap_or_default()))
                || matches!(
                    node.tag_name().name().to_ascii_lowercase().as_str(),
                    "script" | "foreignobject" | "iframe" | "object" | "embed" | "audio" | "video"
                )
            {
                return Err(Error::Invalid("unsafe or oversized SVG".into()));
            }
            for attr in node.attributes() {
                let name = attr.name().to_ascii_lowercase();
                let value = attr.value().trim();
                if name.starts_with("on")
                    || (matches!(
                        name.as_str(),
                        "style" | "filter" | "fill" | "stroke" | "mask" | "clip-path"
                    ) && !Self::safe_css(value))
                    || (matches!(name.as_str(), "href" | "src")
                        && !value.is_empty()
                        && !value.starts_with('#')
                        && !value
                            .get(..11)
                            .is_some_and(|prefix| prefix.eq_ignore_ascii_case("data:image/")))
                {
                    return Err(Error::Invalid("active or external SVG reference".into()));
                }
            }
        }
        Ok(xml)
    }

    fn safe_css(value: &str) -> bool {
        let compact: String = value
            .chars()
            .filter(|c| !c.is_whitespace())
            .map(|c| c.to_ascii_lowercase())
            .collect();
        if compact.contains("@import") || compact.contains("javascript:") {
            return false;
        }
        compact.split("url(").skip(1).all(|url| {
            let url = url.trim_start_matches(['\'', '"']);
            url.starts_with('#') || url.starts_with("data:image/")
        })
    }

    /// Set the root viewport before layout so SVG preserveAspectRatio controls the fit.
    fn viewport(
        markup: &str,
        intrinsic: [f64; 2],
        [width, height]: [u32; 2],
    ) -> Result<String, Error> {
        let xml = Self::document(markup)?;
        let root = xml.root_element();
        let view_box = root
            .attribute("viewBox")
            .map(|s| {
                s.split(|c: char| c == ',' || c.is_ascii_whitespace())
                    .filter(|part| !part.is_empty())
                    .map(str::parse::<f64>)
                    .collect::<Result<Vec<_>, _>>()
            })
            .transpose()
            .map_err(|_| Error::Invalid("invalid SVG viewBox".into()))?;
        if view_box.as_ref().is_some_and(|v| {
            v.len() != 4 || !v.iter().all(|n| n.is_finite()) || v[2] <= 0. || v[3] <= 0.
        }) {
            return Err(Error::Invalid("invalid SVG viewBox".into()));
        }
        let mut remove = Vec::new();
        for (i, name) in ["width", "height"].into_iter().enumerate() {
            let attribute = root.attribute_node(name);
            if let Some(attr) = attribute {
                remove.push(attr.range());
            }
            let size = attribute
                .and_then(|attr| {
                    attr.value()
                        .trim()
                        .trim_end_matches("px")
                        .parse::<f64>()
                        .ok()
                })
                .or_else(|| view_box.as_ref().map(|v| v[i + 2]));
            if size != Some(intrinsic[i]) || intrinsic[i] <= 0. || intrinsic[i] > 32768. {
                return Err(Error::Invalid("SVG dimensions differ from source".into()));
            }
        }
        let start = root.range().start;
        let pos = start
            + markup[start..]
                .find([' ', '\r', '\n', '\t', '/', '>'])
                .ok_or_else(|| Error::Invalid("invalid SVG opening tag".into()))?;
        let mut attrs = format!(" width=\"{width}\" height=\"{height}\"");
        if view_box.is_none() {
            attrs.push_str(&format!(
                " viewBox=\"0 0 {} {}\"",
                intrinsic[0], intrinsic[1]
            ));
        }
        let mut output = markup.to_owned();
        remove.sort_by_key(|r| r.start);
        for range in remove.into_iter().rev() {
            output.replace_range(range, "");
        }
        output.insert_str(pos, &attrs);
        Ok(output)
    }

    pub fn render(
        &self,
        markup: &str,
        binding: &ProjectMediaBinding,
        target: [u32; 2],
        max_pixels: u64,
    ) -> Result<Vec<u8>, Error> {
        let Some(ProjectMediaPayload::Svg(payload)) = binding.payload.as_deref() else {
            return Err(Error::Invalid("SVG metadata absent".into()));
        };
        let markup = Self::viewport(
            markup,
            [f64::from(payload.width), f64::from(payload.height)],
            target,
        )?;
        let xml = Self::document(&markup)?;
        let options = usvg::Options {
            max_depth: 128,
            ..Default::default()
        };
        let invalid = AtomicBool::new(false);
        let decoded = AtomicU64::new(0);
        let nested = AtomicU64::new(0);
        let embedded_bytes = AtomicU64::new(0);
        // The default string resolver opens paths. Never pass authored URLs to it, even inside filters.
        let resolvers = usvg::Resolvers {
            font: self.resolver(),
            image_href: usvg::ImageHrefResolver {
                resolve_string: Box::new(|_, _, _| None),
                resolve_data: Box::new(|mime, data, options, resolvers| {
                    let bytes = data.len() as u64;
                    let image = if embedded_bytes.fetch_add(bytes, Relaxed) + bytes > 16 << 20 {
                        None
                    } else if mime == "image/svg+xml" {
                        if nested.fetch_add(1, Relaxed) < 8 {
                            std::str::from_utf8(&data)
                                .ok()
                                .and_then(|s| Self::document(s).ok())
                                .and_then(|doc| {
                                    usvg::Tree::from_xmltree(&doc, options, resolvers).ok()
                                })
                                .map(usvg::ImageKind::SVG)
                        } else {
                            None
                        }
                    } else {
                        imagesize::blob_size(&data)
                            .ok()
                            .filter(|s| {
                                s.width.max(s.height) <= 8192
                                    && decoded.fetch_add((s.width * s.height) as u64, Relaxed)
                                        + (s.width * s.height) as u64
                                        <= max_pixels
                            })
                            .and_then(|_| match mime {
                                "image/png" => Some(usvg::ImageKind::PNG(data)),
                                "image/jpg" | "image/jpeg" => Some(usvg::ImageKind::JPEG(data)),
                                "image/webp" => Some(usvg::ImageKind::WEBP(data)),
                                "image/gif" => Some(usvg::ImageKind::GIF(data)),
                                _ => None,
                            })
                    };
                    if image.is_none() {
                        invalid.store(true, Relaxed);
                    }
                    image
                }),
            },
        };
        let tree = usvg::Tree::from_xmltree(&xml, &options, &resolvers)
            .map_err(|e| Error::Invalid(format!("invalid SVG tree: {e}")))?;
        if invalid.load(Relaxed) {
            return Err(Error::Invalid(
                "unsupported or oversized SVG embedded image".into(),
            ));
        }
        let [width, height] = target;
        let mut pixmap = tiny_skia::Pixmap::new(width, height)
            .ok_or_else(|| Error::Invalid("invalid SVG target".into()))?;
        let scale = tiny_skia::Transform::from_scale(
            width as f32 / tree.size().width(),
            height as f32 / tree.size().height(),
        );
        resvg::render(&tree, scale, &mut pixmap.as_mut());
        Ok(pixmap.take_demultiplied())
    }
}
