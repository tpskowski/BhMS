//! Field rules mirror shared/data-schema.mjs. References are checked against
//! the proposed catalog and by deferred, account-scoped foreign keys.
use crate::{
    domain::*,
    error::{Result, bad},
};
use base64::{Engine, engine::general_purpose::STANDARD};
use serde_json::Value;
use std::collections::HashSet;

#[derive(Clone, Copy)]
enum Rule {
    Id,
    Label,
    Trim(usize),
    Text(usize),
    Date,
    Time,
    Choice(&'static [&'static str]),
    Amount,
    Count,
    Quantity,
    Row,
    Minutes,
    Color,
    Ids(usize, usize, bool),
    Labels,
    Legacy,
    Image,
    Jpeg,
    Steps(bool),
    Snapshot,
    Paint,
}
use Rule::*;
const NOTE: Rule = Text(20000);
const SOURCE: Rule = Choice(&["builtin", "user"]);
const STATUS: Rule = Choice(&[
    "unknown",
    "unassembled",
    "assembled",
    "primed",
    "wip",
    "painted",
    "prepainted",
    "to-strip",
    "commissioned",
]);
type Fields = &'static [(&'static str, Rule)];
const BASE: Fields = &[("id", Id), ("createdAt", Time), ("updatedAt", Time)];
const SESSION: Fields = &[
    ("title", Label),
    ("date", Date),
    ("modelIds", Ids(1, 1000, true)),
];
const SESSION_OPT: Fields = &[("durationMinutes", Minutes), ("notes", NOTE)];
const STEP: Fields = &[("id", Id), ("area", Text(500)), ("technique", Label)];
const STEP_OPT: Fields = &[("section", Trim(120)), ("mix", NOTE), ("notes", NOTE)];

fn object(value: &mut Value, required: &[Fields], optional: &[Fields]) -> Result<()> {
    let obj = value.as_object_mut().ok_or(bad("Expected an object."))?;
    for &(key, _) in required.iter().flat_map(|v| v.iter()) {
        if !obj.contains_key(key) {
            return Err(bad("A required record field is missing."));
        }
    }
    for (key, v) in obj {
        let (_, rule) = required
            .iter()
            .chain(optional)
            .flat_map(|v| v.iter())
            .find(|(k, _)| key == k)
            .ok_or(bad("Unknown field."))?;
        check(v, *rule)?;
    }
    Ok(())
}
fn calendar(s: &str) -> bool {
    s.len() == 10
        && s.as_bytes()[4] == b'-'
        && s.as_bytes()[7] == b'-'
        && time::Date::parse(s, time::macros::format_description!("[year]-[month]-[day]")).is_ok()
}
pub(crate) fn timestamp(s: &str) -> bool {
    let Some((day, clock)) = s.strip_suffix('Z').and_then(|s| s.split_once('T')) else {
        return false;
    };
    if !calendar(day) {
        return false;
    }
    let (main, fraction) = clock
        .split_once('.')
        .map_or((clock, None), |(a, b)| (a, Some(b)));
    if fraction
        .is_some_and(|f| f.is_empty() || !f.bytes().all(|b| b.is_ascii_digit()) || main.len() != 8)
    {
        return false;
    }
    let bytes = main.as_bytes();
    matches!(bytes.len(), 5 | 8)
        && bytes[2] == b':'
        && (bytes.len() == 5 || bytes[5] == b':')
        && bytes
            .iter()
            .enumerate()
            .all(|(i, b)| i == 2 || i == 5 || b.is_ascii_digit())
        && &bytes[..2] < b"24".as_slice()
        && &bytes[3..5] < b"60".as_slice()
        && (bytes.len() == 5 || &bytes[6..] < b"60".as_slice())
}
fn check(v: &mut Value, rule: Rule) -> Result<()> {
    let err = bad("Invalid record field, format or length.");
    let ok = match rule {
        Id => v.as_str().is_some_and(valid_id),
        Label => v
            .as_str()
            .is_some_and(|s| !s.trim().is_empty() && s.encode_utf16().count() <= 500),
        Trim(n) => {
            let s = v.as_str().ok_or(err)?.trim();
            if (n != 120 && s.is_empty()) || s.encode_utf16().count() > n {
                return Err(bad("Invalid label length."));
            }
            *v = Value::String(s.to_owned());
            return Ok(());
        }
        Text(n) => v.as_str().is_some_and(|s| s.encode_utf16().count() <= n),
        Date => v.as_str().is_some_and(calendar),
        Time => v.as_str().is_some_and(timestamp),
        Choice(options) => v.as_str().is_some_and(|s| options.contains(&s)),
        Amount => v.as_f64().is_some_and(|x| (0.0..=1e9).contains(&x)),
        Count | Quantity => {
            if (matches!(rule, Quantity) && v == "?") || v.as_u64().is_some_and(|n| n <= 1000000) {
                return Ok(());
            }
            return Err(bad("Invalid quantity."));
        }
        Row => v
            .as_u64()
            .is_some_and(|n| (1..=9007199254740991).contains(&n)),
        Minutes => v.as_u64().is_some_and(|n| (1..=1440).contains(&n)),
        Color => v.as_str().is_some_and(|s| {
            s.len() == 7 && s.starts_with('#') && s[1..].bytes().all(|b| b.is_ascii_hexdigit())
        }),
        Ids(min, max, distinct) => {
            let mut seen = HashSet::new();
            v.as_array().is_some_and(|items| {
                (min..=max).contains(&items.len())
                    && items.iter().all(|i| {
                        i.as_str()
                            .is_some_and(|s| valid_id(s) && (!distinct || seen.insert(s)))
                    })
            })
        }
        Labels => {
            let labels = v.as_array_mut().ok_or(err)?;
            for label in &mut *labels {
                check(label, Label)?
            }
            labels.len() <= 1000
        }
        Legacy => {
            return object(
                v,
                &[&[("sheet", Label), ("row", Row)]],
                &[&[("workbook", Label), ("status", NOTE)]],
            );
        }
        Image => return object(v, &[&[("dataUrl", Jpeg), ("alt", Trim(500))]], &[]),
        Jpeg => v
            .as_str()
            .and_then(|s| s.strip_prefix("data:image/jpeg;base64,"))
            .is_some_and(|s| {
                s.len() <= 699052
                    && STANDARD.decode(s).is_ok_and(|b| {
                        b.len() <= 524288
                            && b.starts_with(&[255, 216, 255])
                            && b.ends_with(&[255, 217])
                    })
            }),
        Steps(historic) => {
            let steps = v.as_array_mut().ok_or(err)?;
            if steps.len() > 500 {
                return Err(bad("Too many recipe steps."));
            }
            let extra: Fields = if historic {
                &[("paint", Paint)]
            } else {
                &[("paintId", Id)]
            };
            for step in &mut *steps {
                object(step, &[STEP], &[STEP_OPT, extra])?;
            }
            return unique(steps);
        }
        Snapshot => {
            return object(
                v,
                &[&[
                    ("recipeId", Id),
                    ("name", Label),
                    ("capturedAt", Time),
                    ("steps", Steps(true)),
                ]],
                &[&[("description", NOTE)]],
            );
        }
        Paint => {
            return object(
                v,
                &[&[("id", Id), ("name", Label), ("companyName", Label)]],
                &[&[("productCode", NOTE), ("colorHex", Color)]],
            );
        }
    };
    if !ok {
        return Err(err);
    }
    Ok(())
}
pub fn command(v: &mut Value) -> Result<()> {
    object(
        v,
        &[SESSION, &[("id", Id)]],
        &[SESSION_OPT, &[("recipeId", Id), ("hobbyStatus", STATUS)]],
    )
}
pub fn record(kind: Kind, r: &mut Value) -> Result<()> {
    match kind {
        Kind::Entries => object(
            r,
            &[
                BASE,
                &[
                    ("name", Label),
                    (
                        "category",
                        Choice(&[
                            "miniature",
                            "terrain",
                            "accessory",
                            "board-game",
                            "supply",
                            "collectible",
                        ]),
                    ),
                    (
                        "ownership",
                        Choice(&["owned", "wishlist", "preordered", "sold"]),
                    ),
                    ("quantity", Quantity),
                    ("hobbyStatus", STATUS),
                ],
            ],
            &[&[
                ("unitScore", Amount),
                ("msrp", Amount),
                ("paid", Amount),
                ("manufacturer", Label),
                ("gameSystem", Label),
                ("faction", Label),
                ("material", Label),
                ("manufacturerId", Id),
                ("gameSystemId", Id),
                ("factionId", Id),
                ("materialId", Id),
                ("acquiredAt", Date),
                ("paintedAt", Date),
                ("notes", NOTE),
                ("storage", NOTE),
                ("seller", NOTE),
                ("itemType", Label),
                ("loadout", NOTE),
                ("boxedSet", Trim(500)),
                ("legacy", Legacy),
            ]],
        ),
        Kind::CustomCatalog => object(
            r,
            &[
                BASE,
                &[
                    (
                        "type",
                        Choice(&["manufacturer", "gameSystem", "faction", "material"]),
                    ),
                    ("value", Label),
                    ("source", SOURCE),
                ],
            ],
            &[&[("parentId", Id)]],
        ),
        Kind::PaintCompanies => object(r, &[BASE, &[("name", Label), ("source", SOURCE)]], &[]),
        Kind::Paints => object(
            r,
            &[
                BASE,
                &[
                    ("companyId", Id),
                    ("name", Label),
                    ("stock", Choice(&["owned", "wanted", "reference"])),
                    ("quantity", Count),
                ],
            ],
            &[&[
                ("productCode", NOTE),
                ("colorHex", Color),
                ("paintType", Label),
                ("notes", NOTE),
            ]],
        ),
        Kind::PaintRecipes => object(
            r,
            &[
                BASE,
                &[
                    ("name", Label),
                    ("steps", Steps(false)),
                    ("modelIds", Ids(0, 50000, false)),
                    ("factions", Labels),
                ],
            ],
            &[&[
                ("description", NOTE),
                ("image", Image),
                ("factionIds", Ids(0, 1000, true)),
            ]],
        ),
        Kind::PaintingSessions => object(
            r,
            &[BASE, SESSION],
            &[
                SESSION_OPT,
                &[("statusApplied", STATUS), ("recipeSnapshot", Snapshot)],
            ],
        ),
    }
}

// A plain replacement must supply all six arrays. Only a recognized portable
// backup may use the older defaults. Record and relationship checks follow.
pub fn upgrade_backup(obj: &mut serde_json::Map<String, Value>) -> Result<Option<u64>> {
    let Some(format) = obj.remove("format") else {
        return Ok(None);
    };
    let invalid = || bad("Invalid or unsupported BhMS backup.");
    if format != "quartermaster-backup" {
        return Err(invalid());
    }
    let version = obj
        .remove("version")
        .and_then(|v| v.as_u64())
        .filter(|n| (1..=3).contains(n))
        .ok_or_else(invalid)?;
    let exported = obj
        .remove("exportedAt")
        .filter(|v| v.as_str().is_some_and(timestamp))
        .ok_or_else(invalid)?;
    if version == 1 {
        for name in [
            "paintCompanies",
            "paints",
            "paintRecipes",
            "paintingSessions",
        ] {
            obj.entry(name).or_insert_with(|| Value::Array(vec![]));
        }
        if !obj
            .get("paintingSessions")
            .and_then(Value::as_array)
            .is_some_and(Vec::is_empty)
        {
            return Err(invalid());
        }
    }
    if version == 3
        && obj
            .get("paintRecipes")
            .and_then(Value::as_array)
            .is_some_and(|rows| rows.iter().any(|r| r.get("factionIds").is_none()))
    {
        return Err(invalid());
    }
    for item in obj
        .get_mut("customCatalog")
        .and_then(Value::as_array_mut)
        .into_iter()
        .flatten()
    {
        let fields = item.as_object_mut().ok_or_else(invalid)?;
        fields
            .entry("source")
            .or_insert_with(|| Value::String("user".into()));
        let created = fields
            .entry("createdAt")
            .or_insert_with(|| exported.clone())
            .clone();
        fields.entry("updatedAt").or_insert(created);
    }
    for row in obj
        .get_mut("entries")
        .and_then(Value::as_array_mut)
        .into_iter()
        .flatten()
    {
        if let Some(fields) = row.as_object_mut() {
            fields.remove("receiptUrl");
            if let Some(legacy) = fields.get_mut("legacy").and_then(Value::as_object_mut) {
                legacy.remove("receipt");
            }
        }
    }
    Ok(Some(version))
}
