package miniadmin

import (
	"bytes"
	"context"
	"crypto/sha256"
	"database/sql"
	"embed"
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"image"
	_ "image/jpeg"
	_ "image/png"
	"slices"
	"strings"
	"time"
	"unicode/utf8"

	_ "golang.org/x/image/webp"
)

//go:embed pilots/*.json template-pages.json
var baseline embed.FS

var (
	ErrTemplateInvalid      = errors.New("invalid mini template")
	ErrTemplateConflict     = errors.New("template revision changed")
	ErrTemplateMissing      = errors.New("unknown template or revision")
	ErrTemplateIncompatible = errors.New("incompatible template contract")
)

type TemplateSpec struct {
	Version int              `json:"schemaVersion"`
	Page    string           `json:"pageKey"`
	Blocks  []map[string]any `json:"blocks"`
}

type TemplateRevision struct {
	Page         string       `json:"pageKey"`
	Revision     int          `json:"revision"`
	Spec         TemplateSpec `json:"spec"`
	Cover        string       `json:"cover"`
	Actions      []string     `json:"actions"`
	Contract     int          `json:"contract"`
	By           string       `json:"author"`
	SavedAt      int64        `json:"savedAt"`
	Note         string       `json:"note"`
	RestoredFrom int          `json:"restoredFrom,omitempty"`
}

type TemplateRelease struct {
	ReleaseID   int    `json:"releaseId"`
	Revision    int    `json:"revision"`
	By          string `json:"approvedBy"`
	PublishedAt int64  `json:"publishedAt"`
}

type TemplateHistory struct {
	Revisions []TemplateRevision `json:"revisions"`
	Releases  []TemplateRelease  `json:"releases"`
}

type TemplateAsset struct {
	Digest string `json:"digest"`
	Data   string `json:"data"`
}

type TemplateDraft struct {
	Base  int          `json:"baseRevision"`
	Spec  TemplateSpec `json:"spec"`
	Cover string       `json:"cover"`
	Note  string       `json:"note"`
}

type TemplateOrigin struct {
	Feature  string
	Position string
	Login    bool
}

type Entry struct {
	Origins    map[string]TemplateOrigin
	Key        string
	Route      string
	Title      string
	Group      string
	Feature    string
	Positions  []string
	Login      bool
	Permission string
	OwnerOnly  bool
	Embedded   bool
	NoCover    bool
	Movable    []string
}

var templatePages = readTemplatePages()

func readTemplatePages() map[string]Entry {
	raw, err := baseline.ReadFile("template-pages.json")
	if err != nil {
		panic(err)
	}
	var entries []Entry
	if err := json.Unmarshal(raw, &entries); err != nil {
		panic(err)
	}
	pages := make(map[string]Entry, len(entries))
	for _, e := range entries {
		if e.Key == "" || len(e.Positions) == 0 || pages[e.Key].Key != "" {
			panic("invalid embedded template page: " + e.Key)
		}
		pages[e.Key] = e
	}
	return pages
}

func TemplateEntry(key string) (Entry, bool) {
	e, ok := templatePages[key]
	return e, ok
}

// Contract 3 describes named sections implemented in the packaged WXML.
func (e Entry) Sections() bool { return e.Key != "feedback.history" && e.Key != "meetups.list" }

func (e Entry) AllowsViewer(grant Grant) bool {
	if grant.Owner {
		return true
	}
	switch e.Permission {
	case "any":
		return len(grant.Permissions) > 0
	case "templates.read":
		return slices.Contains(grant.Permissions, TemplatesEdit) || slices.Contains(grant.Permissions, TemplatesPublish)
	case "owner":
		return false
	default:
		return e.Permission == "" || slices.Contains(grant.Permissions, e.Permission)
	}
}

func defaultTemplate(key string) (TemplateSpec, error) {
	var spec TemplateSpec
	if _, ok := TemplateEntry(key); !ok {
		return spec, ErrTemplateMissing
	}
	raw, err := baseline.ReadFile("pilots/" + key + ".json")
	if err != nil {
		return spec, err
	}
	err = json.Unmarshal(raw, &spec)
	return spec, err
}

// Only fields listed here vary. Binding targets and actions are fixed by the local page.
var textLimits = map[string]int{"title": 24, "subtitle": 48, "label": 16, "all": 7, "hosted": 7, "joined": 7,
	"emptyTitle": 24, "emptyText": 240, "joinedEmptyTitle": 24, "joinedEmptyText": 240}

func validText(v any, limit int) bool {
	text, ok := v.(string)
	return ok && strings.TrimSpace(text) != "" && utf8.RuneCountInString(text) <= limit
}

// The share strip and sheet header have fixed art and one-line controls.
// Keep these limits in sync with the editor's template-contract.js.
var shareTextLimits = map[string]map[string]int{
	"shareCard":     {"title": 8, "unit": 3, "label": 6},
	"rulesHeader":   {"title": 9},
	"shareAction":   {"label": 7, "retry": 7, "login": 7},
	"inviteSuccess": {"signed": 6, "guest": 6},
}

func validateTemplate(key string, s TemplateSpec, cover string) (int, []string, error) {
	base, err := defaultTemplate(key)
	if err != nil {
		return 0, nil, err
	}
	raw, err := json.Marshal(s)
	if err != nil || len(raw) > 16384 || s.Page != key || s.Version != base.Version || len(s.Blocks) < len(base.Blocks) || len(s.Blocks) > len(base.Blocks)+3 {
		return 0, nil, ErrTemplateInvalid
	}
	contract := 1
	if cover != "" || len(s.Blocks) > len(base.Blocks) {
		contract = 2
	}
	entry, _ := TemplateEntry(key)
	if entry.NoCover && cover != "" {
		return 0, nil, ErrTemplateInvalid
	}
	if entry.Sections() {
		contract = 3
	}
	seen := make(map[string]bool)
	actions := []string{}
	slot := 0
	for _, block := range s.Blocks {
		if block["type"] == "notice" {
			if slot == 0 || slot >= len(base.Blocks) || len(block) != 2 || !validText(block["text"], 240) {
				return 0, nil, ErrTemplateInvalid
			}
			continue
		}
		kind, ok := block["type"].(string)
		if !ok || seen[kind] || slot >= len(base.Blocks) {
			return 0, nil, ErrTemplateInvalid
		}
		seen[kind] = true
		shape := base.Blocks[slot]
		if kind != shape["type"] && slices.Contains(entry.Movable, kind) && slices.Contains(entry.Movable, shape["type"].(string)) {
			for _, candidate := range base.Blocks {
				if candidate["type"] == kind {
					shape = candidate
					break
				}
			}
		}
		if kind != shape["type"] || len(block) != len(shape) {
			return 0, nil, ErrTemplateInvalid
		}
		for field, want := range shape {
			v, ok := block[field]
			if !ok {
				return 0, nil, ErrTemplateInvalid
			}
			_, boolean := want.(bool)
			switch {
			case field == "density":
				if v != "comfortable" && v != "compact" {
					return 0, nil, ErrTemplateInvalid
				}
			case field == "tone":
				if v != "plain" && v != "accent" {
					return 0, nil, ErrTemplateInvalid
				}
			case boolean:
				if _, ok := v.(bool); !ok {
					return 0, nil, ErrTemplateInvalid
				}
			case field == "type" || field == "source" || field == "counter" || (strings.HasPrefix(field, "on") && len(field) > 2 && field[2] >= 'A' && field[2] <= 'Z'):
				if v != want {
					return 0, nil, ErrTemplateInvalid
				}
				if strings.HasPrefix(field, "on") {
					actions = append(actions, want.(string))
				}
			default:
				limit := textLimits[field]
				if entry.Sections() {
					limit = 120
				}
				if key == "account.shareRewards" {
					if n := shareTextLimits[kind][field]; n > 0 {
						limit = n
						if text, ok := v.(string); !ok || strings.ContainsAny(text, "\r\n") {
							return 0, nil, ErrTemplateInvalid
						}
					}
				}
				if !validText(v, limit) {
					return 0, nil, ErrTemplateInvalid
				}
			}
		}
		slot++
	}
	if slot != len(base.Blocks) {
		return 0, nil, ErrTemplateInvalid
	}
	slices.Sort(actions)
	return contract, actions, nil
}

func migrateTemplates(db *sql.DB) error {
	tx, err := db.Begin()
	if err != nil {
		return err
	}
	defer tx.Rollback()
	_, err = tx.Exec(`
 CREATE TABLE IF NOT EXISTS mini_template_assets (
 page TEXT NOT NULL, digest TEXT NOT NULL, data TEXT NOT NULL, author TEXT NOT NULL, created INTEGER NOT NULL, PRIMARY KEY(page,digest));
 CREATE TABLE IF NOT EXISTS mini_template_revisions (
 page TEXT NOT NULL, revision INTEGER NOT NULL, spec TEXT NOT NULL, cover TEXT NOT NULL, author TEXT NOT NULL, saved INTEGER NOT NULL,
 note TEXT NOT NULL, restored INTEGER NOT NULL, PRIMARY KEY(page, revision));
 CREATE TABLE IF NOT EXISTS mini_template_releases (
 page TEXT NOT NULL, release INTEGER NOT NULL, revision INTEGER NOT NULL, approver TEXT NOT NULL, published INTEGER NOT NULL, contract INTEGER NOT NULL,
 PRIMARY KEY(page, release), FOREIGN KEY(page,revision) REFERENCES mini_template_revisions(page,revision));`)
	if err != nil {
		return err
	}
	for key := range templatePages {
		spec, e := defaultTemplate(key)
		if e != nil {
			return e
		}
		contract, _, e := validateTemplate(key, spec, "")
		if e != nil {
			return fmt.Errorf("%s: %w", key, e)
		}
		raw, e := json.Marshal(spec)
		if e != nil {
			return e
		}
		if _, e = tx.Exec("INSERT OR IGNORE INTO mini_template_revisions VALUES (?,1,?,'','system',0,'内置初始版本',0)", key, string(raw)); e != nil {
			return e
		}
		if _, e = tx.Exec("INSERT OR IGNORE INTO mini_template_releases VALUES (?,1,1,'system',0,?)", key, contract); e != nil {
			return e
		}
	}
	return tx.Commit()
}

func (s *Store) SaveTemplateAsset(ctx context.Context, key, author, data string) (string, error) {
	if _, ok := TemplateEntry(key); !ok {
		return "", ErrTemplateMissing
	}
	prefix, body, ok := strings.Cut(data, ",")
	if !ok || len(body) > 350000 {
		return "", ErrTemplateInvalid
	}
	raw, err := base64.StdEncoding.Strict().DecodeString(body)
	if err != nil || len(raw) > 256*1024 || base64.StdEncoding.EncodeToString(raw) != body {
		return "", ErrTemplateInvalid
	}
	dim, format, err := image.DecodeConfig(bytes.NewReader(raw))
	if err != nil || !slices.Contains([]string{"jpeg", "png", "webp"}, format) || prefix != "data:image/"+format+";base64" || dim.Width < 1 || dim.Height < 1 || dim.Width > 4096 || dim.Height > 4096 || dim.Width*dim.Height > 8000000 {
		return "", ErrTemplateInvalid
	}
	if _, _, err = image.Decode(bytes.NewReader(raw)); err != nil {
		return "", ErrTemplateInvalid
	}
	digest := fmt.Sprintf("%x", sha256.Sum256(raw))
	_, err = s.db.ExecContext(ctx, "INSERT OR IGNORE INTO mini_template_assets VALUES (?,?,?,?,?)", key, digest, data, author, time.Now().UnixMilli())
	return digest, err
}

func (s *Store) TemplateAsset(ctx context.Context, key, digest string) (TemplateAsset, error) {
	a := TemplateAsset{Digest: digest}
	err := s.db.QueryRowContext(ctx, "SELECT data FROM mini_template_assets WHERE page=? AND digest=?", key, digest).Scan(&a.Data)
	if errors.Is(err, sql.ErrNoRows) {
		err = ErrTemplateMissing
	}
	return a, err
}

const selectRevision = "SELECT page,revision,spec,cover,author,saved,note,restored FROM mini_template_revisions WHERE page=?"

func scanRevision(row interface{ Scan(...any) error }) (TemplateRevision, error) {
	var r TemplateRevision
	var raw string
	err := row.Scan(&r.Page, &r.Revision, &raw, &r.Cover, &r.By, &r.SavedAt, &r.Note, &r.RestoredFrom)
	if errors.Is(err, sql.ErrNoRows) {
		return r, ErrTemplateMissing
	}
	if err != nil {
		return r, err
	}
	if err = json.Unmarshal([]byte(raw), &r.Spec); err != nil {
		return r, err
	}
	// Adapt older defaults on read without rewriting published history.
	for _, block := range r.Spec.Blocks {
		switch {
		case r.Page == "score.history" && block["type"] == "summary":
			defaults, err := defaultTemplate(r.Page)
			if err != nil {
				return r, err
			}
			for field, old := range map[string]string{
				"kicker": "你的功能盒 / 牌局记录", "title": "最近牌局",
				"subtitle": "查看本人参与的已结算牌局，每页展示 5 场。",
			} {
				if block[field] == old {
					block[field] = defaults.Blocks[0][field]
				}
			}
		case r.Page == "ledger.overview" && block["type"] == "controls":
			delete(block, "banquet")
		case (r.Page == "game.gomoku" || r.Page == "game.xiangqi") && block["type"] == "entry":
			if block["history"] == nil || block["history"] == "最近牌局" {
				block["history"] = "历史棋局"
			}
		case r.Page == "game.gomoku" && block["type"] == "modes":
			delete(block, "local")
		case r.Page == "game.xiangqi" && block["type"] == "seats":
			delete(block, "sameScreen")
		}
	}
	r.Contract, r.Actions, err = validateTemplate(r.Page, r.Spec, r.Cover)
	return r, err
}

func (s *Store) TemplateHistory(ctx context.Context, key string) (TemplateHistory, error) {
	var h TemplateHistory
	if _, ok := TemplateEntry(key); !ok {
		return h, ErrTemplateMissing
	}
	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return h, err
	}
	defer tx.Rollback()
	rows, err := tx.QueryContext(ctx, selectRevision+" ORDER BY revision DESC", key)
	if err != nil {
		return h, err
	}
	defer rows.Close()
	for rows.Next() {
		item, e := scanRevision(rows)
		if e != nil {
			return h, e
		}
		h.Revisions = append(h.Revisions, item)
	}
	if err = rows.Err(); err != nil {
		return h, err
	}
	releases, err := tx.QueryContext(ctx, "SELECT release,revision,approver,published FROM mini_template_releases WHERE page=? ORDER BY release DESC", key)
	if err != nil {
		return h, err
	}
	defer releases.Close()
	for releases.Next() {
		var item TemplateRelease
		if err = releases.Scan(&item.ReleaseID, &item.Revision, &item.By, &item.PublishedAt); err != nil {
			return h, err
		}
		h.Releases = append(h.Releases, item)
	}
	return h, releases.Err()
}

func (s *Store) SaveTemplate(ctx context.Context, key, author string, draft TemplateDraft, restore int) (TemplateRevision, error) {
	var out TemplateRevision
	if _, ok := TemplateEntry(key); !ok {
		return out, ErrTemplateMissing
	}
	if draft.Base < 1 || utf8.RuneCountInString(draft.Note) > 80 || restore < 0 {
		return out, ErrTemplateInvalid
	}
	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return out, err
	}
	defer tx.Rollback()
	last, err := scanRevision(tx.QueryRowContext(ctx, selectRevision+" ORDER BY revision DESC LIMIT 1", key))
	if err != nil {
		return out, err
	}
	if last.Revision != draft.Base {
		return out, ErrTemplateConflict
	}
	if restore > 0 {
		source, e := scanRevision(tx.QueryRowContext(ctx, selectRevision+" AND revision=?", key, restore))
		if e != nil {
			return out, e
		}
		draft.Spec, draft.Cover = source.Spec, source.Cover
	}
	contract, actions, err := validateTemplate(key, draft.Spec, draft.Cover)
	if err != nil {
		return out, err
	}
	if draft.Cover != "" {
		var exists bool
		if err = tx.QueryRowContext(ctx, "SELECT EXISTS(SELECT 1 FROM mini_template_assets WHERE page=? AND digest=?)", key, draft.Cover).Scan(&exists); err != nil {
			return out, err
		}
		if !exists {
			return out, ErrTemplateInvalid
		}
	}
	raw, _ := json.Marshal(draft.Spec)
	before, _ := json.Marshal(last.Spec)
	if bytes.Equal(raw, before) && last.Cover == draft.Cover {
		return last, nil
	}
	out = TemplateRevision{Page: key, Revision: draft.Base + 1, Spec: draft.Spec, Cover: draft.Cover, Contract: contract, Actions: actions,
		By: author, SavedAt: time.Now().UnixMilli(), Note: strings.TrimSpace(draft.Note), RestoredFrom: restore}
	_, err = tx.ExecContext(ctx, "INSERT INTO mini_template_revisions VALUES(?,?,?,?,?,?,?,?)", key, out.Revision, string(raw), out.Cover, author, out.SavedAt, out.Note, restore)
	if err != nil {
		return TemplateRevision{}, err
	}
	return out, tx.Commit()
}

// Releasing appends an immutable row. The highest release for this page is its pointer.
// Bind approval to the reviewed revision AND current release to prevent lost updates.
func (s *Store) PublishTemplate(ctx context.Context, key, author string, revision, baseRelease int) (TemplateRelease, error) {
	var out TemplateRelease
	if _, ok := TemplateEntry(key); !ok {
		return out, ErrTemplateMissing
	}
	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return out, err
	}
	defer tx.Rollback()
	var latest, head, live int
	if err = tx.QueryRowContext(ctx, "SELECT release,revision,(SELECT MAX(revision) FROM mini_template_revisions WHERE page=?) FROM mini_template_releases WHERE page=? ORDER BY release DESC LIMIT 1", key, key).Scan(&latest, &live, &head); err != nil {
		return out, err
	}
	if baseRelease != latest || head != revision || live == revision {
		return out, ErrTemplateConflict
	}
	r, err := scanRevision(tx.QueryRowContext(ctx, selectRevision+" AND revision=?", key, revision))
	if err != nil {
		return out, err
	}
	if r.Cover != "" {
		var digest string
		if err = tx.QueryRowContext(ctx, "SELECT digest FROM mini_template_assets WHERE page=? AND digest=?", key, r.Cover).Scan(&digest); err != nil {
			return out, err
		}
	}
	out = TemplateRelease{ReleaseID: latest + 1, Revision: revision, By: author, PublishedAt: time.Now().UnixMilli()}
	if _, err = tx.ExecContext(ctx, "INSERT INTO mini_template_releases VALUES(?,?,?,?,?,?)", key, out.ReleaseID, revision, author, out.PublishedAt, r.Contract); err != nil {
		return TemplateRelease{}, err
	}
	return out, tx.Commit()
}

func (s *Store) PublishedTemplate(ctx context.Context, key string, maxContract int) (TemplateRevision, int, error) {
	return s.PublishedTemplateSince(ctx, key, maxContract, 0)
}

// PublishedTemplateSince returns only release metadata if the caller already
// has the immutable revision. Always select the latest compatible publication
// before comparing versions, so a draft cannot affect the result.
func (s *Store) PublishedTemplateSince(ctx context.Context, key string, maxContract, knownRevision int) (TemplateRevision, int, error) {
	var r TemplateRevision
	var release int
	if _, ok := TemplateEntry(key); !ok {
		return r, 0, ErrTemplateMissing
	}
	err := s.db.QueryRowContext(ctx, "SELECT release,revision,contract FROM mini_template_releases WHERE page=? AND contract<=? ORDER BY release DESC LIMIT 1", key, maxContract).Scan(&release, &r.Revision, &r.Contract)
	if errors.Is(err, sql.ErrNoRows) {
		return r, 0, ErrTemplateIncompatible
	}
	if err != nil {
		return r, 0, err
	}
	if knownRevision > 0 && knownRevision == r.Revision {
		r.Page = key
		return r, release, nil
	}
	r, err = scanRevision(s.db.QueryRowContext(ctx, selectRevision+" AND revision=?", key, r.Revision))
	if err == nil && r.Contract > maxContract {
		return TemplateRevision{}, 0, ErrTemplateIncompatible
	}
	return r, release, err
}
