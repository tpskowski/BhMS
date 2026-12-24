use crate::{
    domain::{Kind::*, *},
    error::{Result, bad},
};
use serde_json::{Value, json};
use std::collections::{HashMap, HashSet};
use uuid::Uuid;

type Key = (String, String, String);
fn key(typ: &str, parent: &str, label: &str) -> Key {
    (
        typ.into(),
        if typ == "faction" {
            parent.into()
        } else {
            String::new()
        },
        label.trim().to_lowercase(),
    )
}
fn item_key(v: &Value) -> Key {
    key(field(v, "type"), field(v, "parentId"), field(v, "value"))
}

#[derive(Default)]
pub(crate) struct Catalog {
    items: HashMap<String, Value>,
    index: HashMap<Key, Vec<String>>,
    factions: HashMap<String, Vec<String>>,
    learned: Vec<Value>,
}
impl Catalog {
    // Offline restores can encounter the six arrays in any order. Validate
    // parents once, then check each stored row against this shared index.
    pub fn checked(items: Vec<Value>) -> Result<Self> {
        let mut catalog = Self::default();
        for item in items {
            catalog.add(item);
        }
        for item in catalog.items.values() {
            catalog.validate_parent(item)?;
        }
        Ok(catalog)
    }
    fn validate_parent(&self, item: &Value) -> Result<()> {
        if let Some(parent) = item["parentId"].as_str() {
            let typ = match field(item, "type") {
                "gameSystem" => "manufacturer",
                "faction" => "gameSystem",
                _ => return Err(bad("Invalid catalog parent.")),
            };
            self.get(parent, typ)?;
        }
        Ok(())
    }
    pub fn check_restored(&mut self, kind: Kind, mut row: Value) -> Result<()> {
        match kind {
            Entries => {
                let before = row.clone();
                self.entry(&mut row, false)?;
                if row != before {
                    return Err(bad("Backup labels do not match their catalog IDs."));
                }
            }
            PaintRecipes => {
                if row.get("factionIds").is_none() {
                    return Err(bad("Missing faction IDs."));
                }
                self.recipe(&mut row)?;
            }
            _ => {}
        }
        Ok(())
    }
    fn add(&mut self, item: Value) {
        let id = field(&item, "id").to_owned();
        let k = item_key(&item);
        if k.0 == "faction" {
            self.factions
                .entry(k.2.clone())
                .or_default()
                .push(id.clone())
        }
        self.index.entry(k).or_default().push(id.clone());
        self.items.insert(id, item);
    }
    fn resolve(
        &mut self,
        typ: &str,
        parent: &str,
        value: &str,
        time: &str,
        all_games: bool,
    ) -> Option<String> {
        let k = key(typ, parent, value);
        let candidates = if all_games {
            self.factions.get(&k.2)
        } else {
            self.index.get(&k)
        };
        if let Some(ids) = candidates {
            return match ids.as_slice() {
                [id] => Some(id.clone()),
                _ => None,
            };
        }
        let id = Uuid::new_v4().to_string();
        let mut item = json!({"id":id,"type":typ,"value":value.trim(),"source":"user","createdAt":time,"updatedAt":time});
        if !parent.is_empty() {
            item["parentId"] = json!(parent)
        }
        self.add(item.clone());
        self.learned.push(item);
        Some(id)
    }
    fn get(&self, id: &str, typ: &str) -> Result<&Value> {
        self.items
            .get(id)
            .filter(|r| r["type"] == typ)
            .ok_or(bad("Missing, referenced or wrong-type catalog item."))
    }
    fn entry(&mut self, row: &mut Value, learn: bool) -> Result<()> {
        for (name, id_key) in CLASSIFICATIONS {
            if learn
                && row.get(id_key).is_none()
                && let Some(label) = row[name].as_str()
            {
                let parent = if name == "faction" {
                    field(row, "gameSystemId")
                } else {
                    ""
                };
                if name == "faction" && row.get("gameSystem").is_some() && parent.is_empty() {
                    continue;
                }
                if let Some(id) = self.resolve(name, parent, label, field(row, "updatedAt"), false)
                {
                    row[id_key] = json!(id)
                }
            }
            if let Some(id) = row[id_key].as_str() {
                let item = self.get(id, name)?;
                if name == "faction"
                    && item.get("parentId").is_some()
                    && item["parentId"] != row["gameSystemId"]
                {
                    return Err(bad("Faction must belong to the selected system."));
                }
                row[name] = item["value"].clone();
            }
        }
        Ok(())
    }
    fn recipe(&mut self, row: &mut Value) -> Result<()> {
        if row.get("factionIds").is_none() {
            let mut ids = Vec::new();
            let mut unresolved = Vec::new();
            for label in list(row, "factions") {
                if let Some(id) = self.resolve(
                    "faction",
                    "",
                    label.as_str().unwrap_or_default(),
                    field(row, "updatedAt"),
                    true,
                ) {
                    if !ids.contains(&id) {
                        ids.push(id)
                    }
                } else {
                    unresolved.push(label.clone())
                }
            }
            row["factions"] = Value::Array(unresolved);
            row["factionIds"] = json!(ids);
        }
        for id in list(row, "factionIds").iter().filter_map(Value::as_str) {
            self.get(id, "faction")?;
        }
        Ok(())
    }
}

// Caller supplies either just referenced catalog IDs or the catalog's label
// index when resolving new text. Only inbound links need revisiting on rename.
#[derive(Clone, Copy, PartialEq)]
pub enum Mode {
    Patch,
    Replace,
    PreserveLinks,
}
pub fn resolve(
    changes: &mut Changes,
    existing: Vec<Value>,
    dependents: Data,
    mode: Mode,
) -> Result<()> {
    let mut catalog = Catalog::default();
    let mut touched = HashSet::new();
    for (&kind, rows) in &changes.upsert {
        for r in rows {
            touched.insert((kind, field(r, "id").to_owned()));
        }
    }
    for (&kind, ids) in &changes.delete {
        for id in ids {
            touched.insert((kind, id.clone()));
        }
    }
    let mut previous = HashMap::new();
    for item in existing {
        let id = field(&item, "id").to_owned();
        if touched.contains(&(CustomCatalog, id.clone())) {
            previous.insert(id, item_key(&item));
        } else {
            catalog.add(item)
        }
    }
    let edits = changes.upsert.get(&CustomCatalog).into_iter().flatten();
    for item in edits.clone() {
        catalog.add(item.clone())
    }
    for item in edits {
        let k = item_key(item);
        if mode == Mode::Patch
            && previous.get(field(item, "id")) != Some(&k)
            && catalog.index.get(&k).is_some_and(|ids| ids.len() > 1)
        {
            return Err(bad("That label already exists in this catalog scope."));
        }
    }
    for item in catalog.items.values() {
        if let Some(parent) = item["parentId"].as_str() {
            // A narrow ID lookup may omit parents of unchanged items.
            if mode != Mode::Patch
                || touched.contains(&(CustomCatalog, field(item, "id").to_owned()))
                || touched.contains(&(CustomCatalog, parent.to_owned()))
            {
                catalog.validate_parent(item)?;
            }
        }
    }
    for entry in changes.upsert.get_mut(&Entries).into_iter().flatten() {
        catalog.entry(entry, mode != Mode::PreserveLinks)?;
    }
    for recipe in changes.upsert.get_mut(&PaintRecipes).into_iter().flatten() {
        catalog.recipe(recipe)?;
    }
    for (kind, rows) in dependents {
        for mut row in rows {
            if touched.contains(&(kind, field(&row, "id").to_owned())) {
                continue;
            }
            match kind {
                Entries => {
                    let before = row.clone();
                    catalog.entry(&mut row, false)?;
                    if row != before {
                        changes.upsert.entry(Entries).or_default().push(row)
                    }
                }
                PaintRecipes => catalog.recipe(&mut row)?,
                _ => {}
            }
        }
    }
    if !catalog.learned.is_empty() {
        changes
            .upsert
            .entry(CustomCatalog)
            .or_default()
            .extend(catalog.learned);
    }
    Ok(())
}
