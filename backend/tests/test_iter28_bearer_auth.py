import os
import requests
import pytest

BASE_URL = os.environ.get("REACT_APP_BACKEND_URL").rstrip("/")
EMAIL = "lynchs2757@gmail.com"
PWD = "Enseignant2026!"


@pytest.fixture(scope="module")
def token():
    r = requests.post(f"{BASE_URL}/api/auth/login", json={"email": EMAIL, "password": PWD})
    assert r.status_code == 200, r.text
    d = r.json()
    assert isinstance(d.get("access_token"), str) and len(d["access_token"]) > 20
    assert d["email"] == EMAIL
    assert "password_hash" not in d
    return d["access_token"]


# Bearer-only auth (no cookies)
def test_me_bearer_only(token):
    r = requests.get(f"{BASE_URL}/api/auth/me", headers={"Authorization": f"Bearer {token}"})
    assert r.status_code == 200, r.text
    assert r.json()["email"] == EMAIL


def test_exams_bearer_only(token):
    r = requests.get(f"{BASE_URL}/api/exams", headers={"Authorization": f"Bearer {token}"})
    assert r.status_code == 200, r.text
    assert isinstance(r.json(), list)


def test_me_without_auth_401():
    r = requests.get(f"{BASE_URL}/api/auth/me")
    assert r.status_code == 401


def test_me_bad_bearer_401():
    r = requests.get(f"{BASE_URL}/api/auth/me", headers={"Authorization": "Bearer garbage.token.x"})
    assert r.status_code == 401


def test_login_still_sets_cookie():
    r = requests.post(f"{BASE_URL}/api/auth/login", json={"email": EMAIL, "password": PWD})
    assert r.status_code == 200
    sc = r.headers.get("set-cookie", "")
    assert "access_token=" in sc and "HttpOnly" in sc
