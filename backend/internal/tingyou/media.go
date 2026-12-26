package tingyou

import (
	"bytes"
	"context"
	"image"
	_ "image/gif"
	"image/jpeg"
	_ "image/png"
	"io"
	"mime"
	"net/http"
	"net/url"
	"regexp"
	"strings"
	"time"

	"golang.org/x/image/draw"
	_ "golang.org/x/image/webp"
)

const pictureBase = "https://file.tingyou8.vip/pic/"

var (
	streamPath  = regexp.MustCompile(`^/stream/[A-Za-z0-9_-][A-Za-z0-9._=-]{1,999}$`)
	pictureName = regexp.MustCompile(`^[A-Za-z0-9_-]{1,100}\.(webp|png|jpe?g|gif)$`)
	byteRange   = regexp.MustCompile(`^bytes=([0-9]{1,18}-[0-9]{0,18}|-[0-9]{1,18})$`)
)

func coverKey(raw string) string {
	name, ok := strings.CutPrefix(raw, pictureBase)
	if !ok || !pictureName.MatchString(name) {
		return ""
	}
	return "library/covers/" + name + ".jpg"
}

// Convert even animated covers to a bounded single JPEG frame for iOS.
func (c *Client) Cover(ctx context.Context, key string) ([]byte, error) {
	name, ok := strings.CutSuffix(key, ".jpg")
	if !ok || !pictureName.MatchString(name) {
		return nil, ErrInvalid
	}
	ctx, cancel := context.WithTimeout(ctx, 9*time.Second)
	defer cancel()
	req, err := http.NewRequestWithContext(ctx, "GET", pictureBase+name, nil)
	if err != nil {
		return nil, ErrInvalid
	}
	res, err := c.http.Do(req)
	if err != nil {
		return nil, err
	}
	defer res.Body.Close()
	const limit = 5 << 20
	if res.StatusCode != 200 || res.ContentLength > limit {
		return nil, ErrProvider
	}
	b, err := io.ReadAll(io.LimitReader(res.Body, limit+1))
	if err != nil || len(b) > limit {
		return nil, ErrProvider
	}
	cfg, _, err := image.DecodeConfig(bytes.NewReader(b))
	if err != nil || cfg.Width < 1 || cfg.Height < 1 || cfg.Width > 3072 || cfg.Height > 3072 || cfg.Width*cfg.Height > 4e6 {
		return nil, ErrProvider
	}
	img, _, err := image.Decode(bytes.NewReader(b))
	if err != nil {
		return nil, ErrProvider
	}
	// Size for the player without sending full-resolution images to the feed.
	if edge := max(cfg.Width, cfg.Height); edge > 640 {
		dst := image.NewRGBA(image.Rect(0, 0, max(1, cfg.Width*640/edge), max(1, cfg.Height*640/edge)))
		draw.ApproxBiLinear.Scale(dst, dst.Bounds(), img, img.Bounds(), draw.Src, nil)
		img = dst
	}
	var buf bytes.Buffer
	if err := jpeg.Encode(&buf, img, &jpeg.Options{Quality: 85}); err != nil {
		return nil, err
	}
	return buf.Bytes(), nil
}

func validStream(raw string) bool {
	u, err := url.Parse(raw)
	return err == nil && u.Scheme == "https" && u.Host == "fmfm.fdhtbz.cn" && u.User == nil && streamPath.MatchString(u.Path) && u.Fragment == ""
}

// Stream relays one byte range, including native audio players' initial probe.
// It never forwards a client cookie, bearer token or arbitrary destination.
func (c *Client) Stream(ctx context.Context, source, method, requested string) (*http.Response, error) {
	if !validStream(source) || (method != "GET" && method != "HEAD") || (requested != "" && !byteRange.MatchString(requested)) {
		return nil, ErrInvalid
	}
	req, err := http.NewRequestWithContext(ctx, method, source, nil)
	if err != nil {
		return nil, ErrInvalid
	}
	if requested != "" {
		req.Header.Set("Range", requested)
	}
	req.Header.Set("Accept-Encoding", "identity")
	res, err := c.http.Do(req)
	if err != nil {
		return nil, ErrProvider
	}
	if res.StatusCode == 416 {
		return res, nil
	}
	kind, _, _ := mime.ParseMediaType(res.Header.Get("Content-Type"))
	if res.StatusCode != 200 && res.StatusCode != 206 || (kind != "audio/mp4" && kind != "audio/mpeg" && kind != "audio/x-m4a" && kind != "audio/aac") ||
		(res.StatusCode == 206 && !strings.HasPrefix(res.Header.Get("Content-Range"), "bytes ")) {
		res.Body.Close()
		return nil, ErrProvider
	}
	return res, nil
}
