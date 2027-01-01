//! Console entry point. A query must never start Electron or its startup scan.
use serde::Deserialize;
use serde_json::{json, Value};
use std::{env, fs, io, os::windows::io::AsRawHandle, path::PathBuf, time::Duration};
use tokio::{
  io::{AsyncReadExt, AsyncWriteExt},
  net::windows::named_pipe::ClientOptions,
  time::timeout,
};
use windows::Win32::{Foundation::HANDLE, System::Pipes::GetNamedPipeServerProcessId};

#[derive(Deserialize)]
struct Session {
  pid: u32,
  token: String,
}

fn error(code: &str, message: &str) -> Value {
  json!({"version":1,"ok":false,"error":{"code":code, "message":message}})
}

async fn request(args: &[String]) -> io::Result<Value> {
  let root = env::var_os("LOCALAPPDATA").ok_or(io::ErrorKind::NotFound)?;
  let file = PathBuf::from(root).join("vnite").join("cli-v1.json");
  let session: Session = serde_json::from_slice(&fs::read(file)?)?;
  let mut pipe = ClientOptions::new().open(format!(r"\\.\pipe\vnite-cli-v1-{}", session.pid))?;
  let mut peer = 0;
  unsafe { GetNamedPipeServerProcessId(HANDLE(pipe.as_raw_handle()), &mut peer)? };
  if peer != session.pid {
    return Err(io::ErrorKind::PermissionDenied.into());
  }
  let frame = json!({ "token": session.token, "args": args }).to_string() + "\n";
  pipe.write_all(frame.as_bytes()).await?;
  let mut output = Vec::new();
  pipe.take(32 * 1024 * 1024).read_to_end(&mut output).await?;
  let reply: Value = serde_json::from_slice(&output)?;
  if reply["version"] != 1 || !reply["ok"].is_boolean() {
    return Err(io::ErrorKind::InvalidData.into());
  }
  Ok(reply)
}

#[tokio::main(flavor = "current_thread")]
async fn main() {
  let args: Vec<_> = env::args().skip(1).collect();
  if args.is_empty() || (args.len() == 1 && matches!(args[0].as_str(), "help" | "--help" | "-h")) {
    println!(
      "{}",
      json!({
        "version": 1, "ok": true, "data": {
          "commands": [
            "status",
            "games [--id ID | --query TEXT] [--missing-bgm]",
            "scan [--scanner ID] [--apply]",
            "review pending [--id ID]",
            "review done --id ID --token TOKEN [--apply]",
            "bgm fill [--id ID] [--apply]",
            "bgm set --id ID --file ABSOLUTE_PATH [--replace] [--apply]",
            "art audit [--id ID] [--kind KIND] [--issues]",
            "art preview --id ID --kind KIND",
            "art frame --id ID [--token TOKEN] [--x 0..100|auto] [--y 0..100|auto] [--inset T,R,B,L|auto] [--logo auto|hide] [--reset] [--sheet | --apply]",
            "art set --id ID --kind KIND --file ABSOLUTE_PATH [--token TOKEN] [--replace] [--apply]"
          ],
          "defaults": "One UTF-8 JSON reply. Run Vnite first. Changes require --apply.",
          "review": "Check status.data.review, then review pending for new games or changed backgrounds. Use the item's token for art frame, art set --kind background and review done. Refresh it after changing the image. Only review done --apply marks this game and background as reviewed locally.",
          "frame": "Local Big Picture focus in percent from left/top of the original. --inset excludes top,right,bottom,left percentages from view. No options reads the layout. --reset clears the layout. --sheet previews proposed crops as one WebP (desktop, TV, tablet, phone). A new image ignores old settings.",
          "scan": "Preview uses configured folders only. Applying may contact configured scrapers.",
          "bgm": "Local files only. Fill never replaces an assignment. Use set --replace for an existing binding.",
          "art": "KIND: cover, background or logo. Preview returns a small base64 WebP. Set imports a local JPEG, PNG or WebP into the game library, which can sync. Review before using --replace.",
          "exitCodes": {"0":"ok","2":"usage","3":"unavailable","4":"busy or conflict","5":"operation failed or partial"}
        }
      })
    );
    return;
  }
  let seconds = if args.iter().any(|x| x == "--apply") {
    1800
  } else {
    120
  };
  let reply = match timeout(Duration::from_secs(seconds), request(&args)).await {
    Ok(Ok(data)) => data,
    Ok(Err(e)) if e.kind() == io::ErrorKind::NotFound => error(
      "NOT_RUNNING",
      "Open Vnite and wait for the library to load.",
    ),
    Ok(Err(_)) => error(
      "UNAVAILABLE",
      "CLI connection failed. Check status before retrying a write.",
    ),
    Err(_) => error(
      "TIMEOUT",
      "The operation may still be running. Check status before retrying.",
    ),
  };
  println!("{reply}");
  if reply["ok"] != true {
    std::process::exit(match reply["error"]["code"].as_str() {
      Some("USAGE") => 2,
      Some("NOT_RUNNING" | "UNAVAILABLE" | "TIMEOUT") => 3,
      Some("BUSY" | "CONFLICT") => 4,
      _ => 5,
    });
  }
}
