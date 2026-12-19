package user

import (
	"context"
	"database/sql"
	"errors"
	"fmt"
	"math/rand/v2"
	"time"
)

var namePrefixes = [...]string{
	"薄荷", "柠檬", "蜜桃", "青柚", "芒果", "西瓜", "橘子", "葡萄",
	"可可", "奶糖", "布丁", "抹茶", "栗子", "芝麻", "冰糖", "椰奶",
	"星河", "月光", "流云", "晨曦", "晚霞", "晴天", "初雪", "春风",
	"山野", "松林", "竹海", "溪水", "枫叶", "向阳", "彩虹", "微风",
}

var nameAnimals = [...]string{
	"海獭", "海豹", "海豚", "企鹅", "白鲸", "水獭", "水豚", "河马",
	"松鼠", "小鹿", "浣熊", "熊猫", "考拉", "树懒", "刺猬", "花猫",
	"橘猫", "柴犬", "柯基", "雪貂", "白兔", "小羊", "小熊", "小象",
	"麻雀", "云雀", "白鹭", "天鹅", "鹦鹉", "喜鹊", "燕子", "飞鱼",
}

// Check within the caller's transaction. Manually chosen names may still be shared.
func newWeChatDisplayName(ctx context.Context, tx *sql.Tx) (string, error) {
	for range 10 {
		prefix := namePrefixes[rand.IntN(len(namePrefixes))]
		animal := nameAnimals[rand.IntN(len(nameAnimals))]
		name := fmt.Sprintf("%s%s%03d", prefix, animal, rand.IntN(1000))
		var taken bool
		if err := tx.QueryRowContext(ctx, `SELECT EXISTS(SELECT 1 FROM users WHERE display_name = ?)`, name).Scan(&taken); err != nil {
			return "", err
		}
		if !taken {
			return name, nil
		}
	}
	return "", errors.New("could not find an unused wechat display name")
}

func (s *Store) migrateWeChatDisplayNames() error {
	tx, err := s.db.Begin()
	if err != nil {
		return err
	}
	defer tx.Rollback()

	// Run once so users can choose the old placeholder themselves after the upgrade.
	result, err := tx.Exec(`INSERT INTO user_migrations (name) VALUES ('wechat_display_names') ON CONFLICT DO NOTHING`)
	if err != nil {
		return err
	}
	if n, err := result.RowsAffected(); err != nil || n == 0 {
		return err
	}

	now := time.Now().Unix()
	for {
		var id string
		err := tx.QueryRow(`SELECT id FROM users WHERE account_type = 'wechat' AND display_name = '微信牌友' LIMIT 1`).Scan(&id)
		if errors.Is(err, sql.ErrNoRows) {
			return tx.Commit()
		}
		if err != nil {
			return err
		}
		name, err := newWeChatDisplayName(context.Background(), tx)
		if err != nil {
			return err
		}
		if _, err := tx.Exec(`UPDATE users SET display_name = ?, updated_at = ? WHERE id = ?`, name, now, id); err != nil {
			return err
		}
	}
}
