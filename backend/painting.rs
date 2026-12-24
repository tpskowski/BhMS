use crate::{
    domain::{Kind::*, *},
    error::{Result, bad, internal},
    repository::{indexed, selected},
};
use serde_json::{Value, json};
use sqlx::SqliteConnection;

pub async fn log(db: &mut SqliteConnection, uid: &str, mut session: Value) -> Result<Changes> {
    if !selected(db, uid, PaintingSessions, &[field(&session, "id")].into())
        .await?
        .is_empty()
    {
        return Err(bad("Session already exists."));
    }
    let time = now();
    session["createdAt"] = json!(time);
    session["updatedAt"] = json!(time);
    let fields = session.as_object_mut().ok_or_else(internal)?;
    let status = fields.remove("hobbyStatus");
    if let Some(recipe_id) = fields.remove("recipeId") {
        let mut recipe = selected(
            db,
            uid,
            PaintRecipes,
            &[recipe_id.as_str().ok_or_else(internal)?].into(),
        )
        .await?
        .pop()
        .ok_or(bad("Choose a recipe in this account."))?;
        let paints = indexed(
            db,
            uid,
            Paints,
            list(&recipe, "steps")
                .iter()
                .filter_map(|v| v["paintId"].as_str())
                .collect(),
        )
        .await?;
        let companies = indexed(
            db,
            uid,
            PaintCompanies,
            paints.values().map(|r| field(r, "companyId")).collect(),
        )
        .await?;
        let mut snapshot = json!({"recipeId":recipe_id,"name":recipe["name"],"capturedAt":time});
        if let Some(desc) = recipe.get("description") {
            snapshot["description"] = desc.clone();
        }
        for step in recipe["steps"].as_array_mut().ok_or_else(internal)? {
            if let Some(id) = step.as_object_mut().ok_or_else(internal)?.remove("paintId") {
                let paint = paints
                    .get(id.as_str().ok_or_else(internal)?)
                    .ok_or_else(internal)?;
                let company = companies
                    .get(field(paint, "companyId"))
                    .ok_or_else(internal)?;
                let mut copy = json!({"id":id,"name":paint["name"],"companyName":company["name"]});
                for key in ["productCode", "colorHex"] {
                    if let Some(v) = paint.get(key) {
                        copy[key] = v.clone();
                    }
                }
                step["paint"] = copy;
            }
        }
        snapshot["steps"] = recipe["steps"].take();
        session["recipeSnapshot"] = snapshot;
    }
    let mut changes = Changes::default();
    if let Some(status) = status {
        let models = indexed(
            db,
            uid,
            Entries,
            list(&session, "modelIds")
                .iter()
                .filter_map(Value::as_str)
                .collect(),
        )
        .await?;
        let rows = changes.upsert.entry(Entries).or_default();
        for mut model in models.into_values() {
            model["updatedAt"] = json!(time);
            model["hobbyStatus"] = status.clone();
            if status == "painted" {
                model["paintedAt"] = session["date"].clone();
            }
            rows.push(model);
        }
        session["statusApplied"] = status;
    }
    changes.upsert.insert(PaintingSessions, vec![session]);
    changes.validate(false)?;
    Ok(changes)
}
