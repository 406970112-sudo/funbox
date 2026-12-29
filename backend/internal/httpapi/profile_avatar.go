package httpapi

import (
	"crypto/sha256"
	"encoding/hex"
	"io"
	"os"
	"path/filepath"
	"strings"
)

// An old deployment may still advertise a plain HTTP origin. A relative
// path lets clients use their own HTTPS API gateway until it is upgraded.
func (s *Server) avatarURL(file string) string {
	if file == "" {
		return ""
	}
	path := "/avatars/" + file
	base := strings.TrimRight(strings.TrimSpace(s.cfg.Server.PublicBaseURL), "/")
	if strings.HasPrefix(base, "https://") {
		return base + path
	}
	return path
}

// Uploads use opaque filenames, including presets saved before this release.
// Only an exact match can substitute an online preset for the account photo.
func (s *Server) lookupAvatarPreset(name string) string {
	if filepath.Ext(name) != ".jpg" {
		return ""
	}
	return avatarPresetBySHA256[s.avatarDigest(name, maxPresetBytes)]
}

func (s *Server) boardAvatar(name string) (string, string) {
	digest := s.avatarDigest(name, s.cfg.Storage.MaxAvatarBytes)
	return avatarPresetBySHA256[digest], digest
}

func (s *Server) avatarDigest(name string, limit int64) string {
	f, err := os.Open(filepath.Join(s.cfg.Storage.AvatarDir, filepath.Base(name)))
	if err != nil {
		return ""
	}
	defer f.Close()
	if info, err := f.Stat(); err != nil || info.Size() > limit {
		return ""
	}
	hash := sha256.New()
	if n, err := io.Copy(hash, io.LimitReader(f, limit+1)); err != nil || n > limit {
		return ""
	}
	return hex.EncodeToString(hash.Sum(nil))
}
