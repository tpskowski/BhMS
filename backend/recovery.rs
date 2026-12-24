use crate::{
    database,
    domain::now,
    password::{self, Workers},
};
use anyhow::{Result, bail, ensure};
use sqlx::{Connection, SqliteConnection};
use std::{
    io::{self, IsTerminal, Read},
    path::Path,
};

fn read_password(pipe: bool) -> Result<String> {
    if pipe {
        ensure!(
            !io::stdin().is_terminal(),
            "pipe input or use the hidden prompt"
        );
        let mut input = String::new();
        io::stdin().take(1024).read_to_string(&mut input)?;
        if input.ends_with('\n') {
            input.pop();
            if input.ends_with('\r') {
                input.pop();
            }
        }
        password::validate(&input)?;
        Ok(input)
    } else {
        ensure!(
            io::stdin().is_terminal(),
            "use --password-stdin with a pipe"
        );
        let password = rpassword::prompt_password("New password (hidden): ")?;
        password::validate(&password)?;
        ensure!(
            password == rpassword::prompt_password("Repeat password (hidden): ")?,
            "passwords did not match"
        );
        Ok(password)
    }
}
pub async fn reset(db: &mut SqliteConnection, name: &str, password: String) -> Result<()> {
    let hash = Workers::new().hash(password).await?;
    let mut tx = db.begin_with("BEGIN IMMEDIATE").await?;
    let id: Option<String> = sqlx::query_scalar(
        "UPDATE users SET password_hash=?, disabled=0,updated_at=?
             WHERE username=? COLLATE NOCASE AND role='admin'
             RETURNING id",
    )
    .bind(hash)
    .bind(now())
    .bind(name)
    .fetch_optional(&mut *tx)
    .await?;
    let Some(id) = id else {
        bail!("administrator not found")
    };
    sqlx::query("DELETE FROM sessions WHERE user_id=?")
        .bind(id)
        .execute(&mut *tx)
        .await?;
    tx.commit().await?;
    Ok(())
}
pub async fn run(path: &Path, args: &[String]) -> Result<()> {
    if matches!(args,[flag] if flag=="--list") {
        let mut db = database::existing(path, true).await?;
        let admins: Vec<(String, bool)> = sqlx::query_as(
            "SELECT username,disabled FROM users WHERE role='admin' ORDER BY username",
        )
        .fetch_all(&mut db)
        .await?;
        for (name, disabled) in admins {
            println!("{name}{}", if disabled { " (disabled)" } else { "" });
        }
        return Ok(());
    }
    let (name, pipe) = match args {
        [name] => (name, false),
        [name, flag] if flag == "--password-stdin" => (name, true),
        _ => bail!("recover --list | recover USERNAME [--password-stdin]"),
    };
    let mut db = database::existing(path, false).await?;
    let password = tokio::task::spawn_blocking(move || read_password(pipe)).await??;
    reset(&mut db, name, password).await?;
    println!("Password reset and sessions revoked.");
    Ok(())
}
