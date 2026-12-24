//! Wire names are also the persisted SQLite discriminators.
use crate::error::{Result, bad};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::collections::{BTreeMap, HashSet};

#[derive(Clone, Copy, Debug, Hash, PartialEq, Eq, Ord, PartialOrd, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum Kind {
    Entries,
    CustomCatalog,
    PaintCompanies,
    Paints,
    PaintRecipes,
    PaintingSessions,
}
use Kind::*;
pub const KINDS: [Kind; 6] = [
    Entries,
    CustomCatalog,
    PaintCompanies,
    Paints,
    PaintRecipes,
    PaintingSessions,
];
impl Kind {
    pub fn name(self) -> &'static str {
        match self {
            Entries => "entries",
            CustomCatalog => "customCatalog",
            PaintCompanies => "paintCompanies",
            Paints => "paints",
            PaintRecipes => "paintRecipes",
            PaintingSessions => "paintingSessions",
        }
    }
    pub fn parse(name: &str) -> Result<Self> {
        KINDS
            .into_iter()
            .find(|k| k.name() == name)
            .ok_or(bad("Unknown record type."))
    }
}
pub type Data = BTreeMap<Kind, Vec<Value>>;
pub type Deletes = BTreeMap<Kind, Vec<String>>;
#[derive(Default, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Changes {
    #[serde(default)]
    pub upsert: Data,
    #[serde(default)]
    pub delete: Deletes,
}
impl Changes {
    pub fn validate(&mut self, replace: bool) -> Result<()> {
        if replace && self.upsert.len() != KINDS.len() {
            return Err(bad("Replacement requires all six arrays."));
        }
        for (&kind, rows) in &mut self.upsert {
            if rows.len() > 50000 {
                return Err(bad("Record limit exceeded."));
            }
            for row in &mut *rows {
                crate::validation::record(kind, row)?;
            }
            unique(rows)?;
        }
        for (kind, ids) in &mut self.delete {
            if ids.len() > 50000 || ids.iter().any(|s| !valid_id(s)) {
                return Err(bad("Invalid deletion."));
            }
            let replaced: HashSet<_> = self
                .upsert
                .get(kind)
                .into_iter()
                .flatten()
                .map(|v| field(v, "id"))
                .collect();
            ids.sort_unstable();
            ids.dedup();
            ids.retain(|s| !replaced.contains(s.as_str()));
        }
        Ok(())
    }
    pub fn len(&self) -> usize {
        self.upsert.values().map(Vec::len).sum::<usize>()
            + self.delete.values().map(Vec::len).sum::<usize>()
    }
}
pub fn empty() -> Data {
    KINDS.into_iter().map(|k| (k, vec![])).collect()
}
pub fn valid_id(s: &str) -> bool {
    !s.is_empty() && !s.contains('\0') && s.encode_utf16().count() <= 200
}
pub fn unique(rows: &[Value]) -> Result<()> {
    let mut seen = HashSet::new();
    if rows.iter().any(|r| !seen.insert(field(r, "id"))) {
        return Err(bad("Duplicate ID."));
    }
    Ok(())
}
pub fn now() -> String {
    let t = time::OffsetDateTime::now_utc();
    format!(
        "{}T{:02}:{:02}:{:02}.{:03}Z",
        t.date(),
        t.hour(),
        t.minute(),
        t.second(),
        t.millisecond()
    )
}
pub fn millis() -> i64 {
    (time::OffsetDateTime::now_utc().unix_timestamp_nanos() / 1_000_000) as i64
}
// Only used on validated records. Optional fields have no empty-string IDs.
pub fn field<'a>(row: &'a Value, key: &str) -> &'a str {
    row[key].as_str().unwrap_or_default()
}
pub fn list<'a>(row: &'a Value, key: &str) -> &'a [Value] {
    row[key].as_array().map(Vec::as_slice).unwrap_or_default()
}
pub const CLASSIFICATIONS: [(&str, &str); 4] = [
    ("manufacturer", "manufacturerId"),
    ("gameSystem", "gameSystemId"),
    ("faction", "factionId"),
    ("material", "materialId"),
];

pub fn links(kind: Kind, r: &Value) -> Vec<(Kind, &str)> {
    let mut links = Vec::new();
    match kind {
        Entries => {
            for (_, key) in CLASSIFICATIONS {
                if let Some(id) = r[key].as_str() {
                    links.push((CustomCatalog, id))
                }
            }
        }
        CustomCatalog => {
            if let Some(parent) = r["parentId"].as_str() {
                links.push((CustomCatalog, parent))
            }
        }
        PaintCompanies => {}
        Paints => links.push((PaintCompanies, field(r, "companyId"))),
        PaintRecipes | PaintingSessions => {
            links.extend(
                list(r, "modelIds")
                    .iter()
                    .filter_map(Value::as_str)
                    .map(|id| (Entries, id)),
            );
            if kind == PaintRecipes {
                links.extend(
                    list(r, "factionIds")
                        .iter()
                        .filter_map(Value::as_str)
                        .map(|id| (CustomCatalog, id)),
                );
                links.extend(
                    list(r, "steps")
                        .iter()
                        .filter_map(|s| s["paintId"].as_str())
                        .map(|id| (Paints, id)),
                );
            }
        }
    }
    links
}
