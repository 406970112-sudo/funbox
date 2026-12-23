package httpapi

import (
	"net/http"
	"strings"
	"testing"

	"my-first-expo-app/backend/internal/miniadmin"
)

func shareAuthRequest(t *testing.T, c *http.Client, url, code, body string, status int) {
	t.Helper()
	req, err := http.NewRequest("POST", url, strings.NewReader(body))
	if err != nil {
		t.Fatal(err)
	}
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("X-Funbox-Share", code)
	resp, err := c.Do(req)
	if err != nil {
		t.Fatal(err)
	}
	defer resp.Body.Close()
	if resp.StatusCode != status {
		t.Fatalf("%s: %d", url, resp.StatusCode)
	}
}

func TestShareHTTP(t *testing.T) {
	f := newAdminUsersTestServer(t)
	c, root := f.Server.Client(), f.Server.URL+rewardsPath
	post := func(path, token, body string, status int) map[string]any {
		return requestJSON[map[string]any](t, c, "POST", root+"/share/"+path, body, token, status)
	}
	post("code", "", "{}", 401)
	code := post("code", f.MemberToken, "{}", 200)["code"].(string)
	body := `{"code":"` + code + `"}`
	post("accept", "", body, 401)
	post("accept", f.MemberToken, body, 200)
	post("accept", f.AdminToken, body, 200)
	post("accept", f.AdminToken, body, 200)
	url := f.Server.URL + "/api/v1/auth/"
	shareAuthRequest(t, c, url+"login", code, `{"username":"13800000003","password":"wrong"}`, 401)
	shareAuthRequest(t, c, url+"login", code, `{"username":"13800000003","password":"password-123"}`, 200)
	shareAuthRequest(t, c, url+"register", code, `{"username":"13800000943","password":"password-123","displayName":"新好友","securityQuestion":"问题","securityAnswer":"答案"}`, 201)
	w := requestJSON[struct{ Wallet miniadmin.Wallet }](t, c, "GET", root, "", f.MemberToken, 200).Wallet
	if w.Balance != 120 || len(w.History) != 3 || w.History[0].Source != "share-new" || w.History[1].Source != "share-existing" {
		t.Fatalf("%+v", w)
	}
}
