//! Starts, talks to and stops the local Node.js service. Desktop only.

use std::{
    io::{BufRead, BufReader},
    path::Path,
    process::{Child, ChildStdin, Command, Stdio},
    sync::{Arc, Condvar, Mutex},
    thread,
    time::{Duration, Instant},
};

const START_TIMEOUT: Duration = Duration::from_secs(60);
const STOP_TIMEOUT: Duration = Duration::from_secs(3);
const MAX_REPLY_BYTES: u64 = 256 * 1024 * 1024;

#[derive(Clone)]
enum Status {
    Starting,
    Ready(u16),
    Failed(String),
}

type Shared = Arc<(Mutex<Status>, Condvar)>;

#[derive(serde::Serialize)]
pub struct Reply {
    status: u16,
    body: serde_json::Value,
}

pub struct Service {
    status: Shared,
    token: String,
    child: Mutex<Option<(Child, Option<ChildStdin>)>>,
    agent: ureq::Agent,
}

fn set(shared: &Shared, next: Status) {
    *shared.0.lock().unwrap() = next;
    shared.1.notify_all();
}

fn ready_port(line: &str) -> Option<u16> {
    let json = line.strip_prefix("YOURTR_READY ")?;
    let value: serde_json::Value = serde_json::from_str(json).ok()?;
    u16::try_from(value.get("port")?.as_u64()?).ok().filter(|port| *port != 0)
}

fn allowed(method: &str, path: &str) -> bool {
    matches!(method, "GET" | "POST" | "PUT" | "PATCH" | "DELETE")
        && path.starts_with("/api/")
        && !path.contains("..")
        && path.bytes().all(|b| b.is_ascii_alphanumeric() || b"/-_".contains(&b))
}

fn new_token() -> Result<String, String> {
    let mut bytes = [0u8; 32];
    getrandom::fill(&mut bytes).map_err(|e| e.to_string())?;
    Ok(bytes.iter().map(|b| format!("{b:02x}")).collect())
}

impl Service {
    /// Never fails outright: a start problem is reported to the UI by `wait`.
    pub fn start(node: &Path, script: &Path, data_dir: &Path) -> Self {
        let status: Shared = Arc::new((Mutex::new(Status::Starting), Condvar::new()));
        let token = new_token();
        let child = token.as_ref().map_err(Clone::clone).and_then(|token| {
            spawn(node, script, data_dir, token, status.clone())
        });
        let child = match child {
            Ok(child) => Some(child),
            Err(error) => {
                set(&status, Status::Failed(error));
                None
            }
        };
        let agent = ureq::Agent::config_builder()
            .http_status_as_error(false)
            .proxy(None) // never send local data through a system proxy
            .max_redirects(0)
            .timeout_global(Some(Duration::from_secs(120)))
            .build()
            .into();
        Self { status, token: token.unwrap_or_default(), child: Mutex::new(child), agent }
    }

    /// Blocks until the service reports its port, fails, or takes too long.
    pub fn wait(&self) -> Result<u16, String> {
        let deadline = Instant::now() + START_TIMEOUT;
        let mut status = self.status.0.lock().unwrap();
        loop {
            match &*status {
                Status::Ready(port) => return Ok(*port),
                Status::Failed(error) => return Err(error.clone()),
                Status::Starting => {
                    let left = deadline.saturating_duration_since(Instant::now());
                    if left.is_zero() {
                        return Err("The local service took too long to start.".into());
                    }
                    status = self.status.1.wait_timeout(status, left).unwrap().0;
                }
            }
        }
    }

    pub fn request(&self, method: &str, path: &str, body: Option<String>) -> Result<Reply, String> {
        if !allowed(method, path) {
            return Err("That request is not allowed.".into());
        }
        let port = self.wait()?;
        let request = ureq::http::Request::builder()
            .method(method)
            .uri(format!("http://127.0.0.1:{port}{path}"))
            .header("x-yourtr-token", &self.token)
            .header("content-type", "application/json");
        let failed = |e: &dyn std::fmt::Display| format!("Could not reach the local service: {e}");
        let mut response = match body {
            Some(body) => self.agent.run(request.body(body).map_err(|e| failed(&e))?),
            None => self.agent.run(request.body(()).map_err(|e| failed(&e))?),
        }
        .map_err(|e| failed(&e))?;
        let text = response
            .body_mut()
            .with_config()
            .limit(MAX_REPLY_BYTES)
            .read_to_string()
            .map_err(|e| failed(&e))?;
        Ok(Reply {
            status: response.status().as_u16(),
            body: serde_json::from_str(&text).map_err(|e| failed(&e))?,
        })
    }

    /// Closes the service's input so it saves and exits; forces it only if it does not.
    pub fn stop(&self) {
        let Some((mut child, stdin)) = self.child.lock().unwrap().take() else { return };
        drop(stdin);
        let deadline = Instant::now() + STOP_TIMEOUT;
        while Instant::now() < deadline {
            if !matches!(child.try_wait(), Ok(None)) {
                return;
            }
            thread::sleep(Duration::from_millis(50));
        }
        let _ = child.kill();
        let _ = child.wait();
    }
}

fn spawn(
    node: &Path,
    script: &Path,
    data_dir: &Path,
    token: &str,
    status: Shared,
) -> Result<(Child, Option<ChildStdin>), String> {
    let mut command = Command::new(node);
    command
        .arg(script)
        .env_remove("NODE_OPTIONS")
        .env_remove("NODE_PATH")
        .env("YOURTR_DESKTOP", "1")
        .env("YOURTR_PORT", "0")
        .env("YOURTR_API_TOKEN", token)
        .env("YOURTR_DATA_DIR", data_dir)
        .env("YOURTR_COPY_BROWSER_DATA", "1")
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        command.creation_flags(0x0800_0000); // CREATE_NO_WINDOW
    }
    let mut child = command.spawn().map_err(|e| format!("Could not start the local service: {e}"))?;
    let stdin = child.stdin.take();
    let stdout = child.stdout.take().expect("stdout is piped");
    let stderr = child.stderr.take().expect("stderr is piped");
    let errors = thread::spawn(move || {
        let mut last = String::new();
        for line in BufReader::new(stderr).lines().map_while(Result::ok) {
            eprintln!("[service] {line}");
            // Keep the most useful line to show if start-up fails.
            if line.contains("Error") || line.contains("could not") {
                last = line;
            }
        }
        last
    });
    thread::spawn(move || {
        for line in BufReader::new(stdout).lines().map_while(Result::ok) {
            if let Some(port) = ready_port(&line) {
                set(&status, Status::Ready(port));
            }
        }
        // Output only closes when the service has stopped.
        let detail = errors.join().unwrap_or_default();
        set(&status, Status::Failed(format!("The local service stopped. {detail}").trim().into()));
    });
    Ok((child, stdin))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_only_a_valid_ready_line() {
        assert_eq!(ready_port(r#"YOURTR_READY {"port":5123}"#), Some(5123));
        assert_eq!(ready_port(r#"YOURTR_READY {"port":0}"#), None);
        assert_eq!(ready_port(r#"YOURTR_READY {"port":70000}"#), None);
        assert_eq!(ready_port("ready on 5123"), None);
    }

    #[test]
    fn forwards_only_local_api_paths() {
        assert!(allowed("GET", "/api/workspaces/latest"));
        assert!(!allowed("GET", "http://example.com/api/x"));
        assert!(!allowed("GET", "/api/../secret"));
        assert!(!allowed("GET", "/api/x\r\nHost: a"));
        assert!(!allowed("TRACE", "/api/health"));
    }

    #[test]
    fn reports_a_missing_runtime() {
        let missing = Path::new("/no/such/node");
        let service = Service::start(missing, missing, missing);
        assert!(service.wait().unwrap_err().starts_with("Could not start"));
        service.stop();
    }
}
