"""P7.10 git-aware context: project root handling regressions.

Guards the shadowing bug where the per-file loop variable `path` overwrote
the project-root param in _import_project_files, so every DB-stored import
got a bogus `projects.path` (last file's relative path) and git endpoints
either 501'd ("git is not available" from a FileNotFoundError on cwd) or —
worse — silently ran git in the backend's own repo.
"""
import subprocess

import database


def _import(client, name, files, **extra):
    resp = client.post("/api/projects", json={"name": name, "files": files, **extra})
    assert resp.status_code == 200, resp.text
    return resp.json()["id"]


def test_json_import_without_path_stores_no_root(client):
    pid = _import(client, "dbonly", [{"path": "a.py", "content": "x = 1\n"}])
    proj = database.project_get(pid)
    assert proj is not None
    assert proj["path"] is None, (
        "projects.path must stay None for DB-stored imports — it used to be "
        f"polluted with the last file's relative path, got {proj['path']!r}"
    )


def test_git_status_without_root_is_400_not_501(client):
    pid = _import(client, "dbonly2", [{"path": "a.py", "content": "x = 1\n"}])
    resp = client.post(f"/api/projects/{pid}/git-status", json={})
    assert resp.status_code == 400
    assert "git root" in resp.json()["detail"]


def test_git_status_with_real_repo_root(client, tmp_path):
    repo = tmp_path / "repo"
    repo.mkdir()
    subprocess.run(["git", "init", "-q"], cwd=repo, check=True)
    (repo / "tracked.py").write_text("a = 1\n")
    subprocess.run(["git", "add", "."], cwd=repo, check=True)
    subprocess.run(["git", "-c", "user.email=t@t", "-c", "user.name=t",
                    "commit", "-qm", "init"], cwd=repo, check=True)
    (repo / "tracked.py").write_text("a = 2\n")

    pid = _import(client, "gitproj", [{"path": "tracked.py", "content": "a = 2\n"}],
                  path=str(repo))
    resp = client.post(f"/api/projects/{pid}/git-status", json={})
    assert resp.status_code == 200, resp.text
    data = resp.json()
    assert data["root"] == str(repo)
    assert any(f["path"] == "tracked.py" and f["status"].startswith("M")
               for f in data["files"])

    diff = client.post(f"/api/projects/{pid}/git-diff", json={"path": "tracked.py"})
    assert diff.status_code == 200
    assert "-a = 1" in diff.json()["diff"] and "+a = 2" in diff.json()["diff"]


def test_stale_nonexistent_root_is_400(client, tmp_path):
    pid = _import(client, "stale", [{"path": "a.py", "content": "x = 1\n"}],
                  path=str(tmp_path / "deleted-dir"))
    resp = client.post(f"/api/projects/{pid}/git-status", json={})
    assert resp.status_code == 400
