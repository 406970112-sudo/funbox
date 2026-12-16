// Mirrors backend/internal/miniadmin/pilots. Validated in the contract tests.
module.exports = {
  "feedback.history": {
    "schemaVersion": 1,
    "pageKey": "feedback.history",
    "blocks": [
      {
        "type": "heading",
        "title": "我的反馈",
        "counter": "unreadCount"
      },
      {
        "type": "recordList",
        "source": "items",
        "density": "comfortable",
        "showTime": true,
        "emptyTitle": "暂无反馈记录",
        "emptyText": "提交后的处理进度和回复会显示在这里。",
        "onSelect": "feedback.openDetail"
      },
      {
        "type": "pager",
        "onPrev": "page.prev",
        "onNext": "page.next"
      }
    ]
  },
  "meetups.list": {
    "schemaVersion": 1,
    "pageKey": "meetups.list",
    "blocks": [
      {
        "type": "banner",
        "title": "周末，约一局！",
        "subtitle": "发个邀请，等好友来凑齐"
      },
      {
        "type": "tabs",
        "all": "全部",
        "hosted": "我发起的",
        "joined": "我参加的",
        "onChange": "meetups.filter"
      },
      {
        "type": "meetupList",
        "source": "items",
        "density": "comfortable",
        "showPlace": true,
        "showMembers": true,
        "emptyTitle": "还没有组局",
        "emptyText": "发起一场聚会，把邀请卡分享到微信群",
        "joinedEmptyTitle": "还没参加过组局",
        "joinedEmptyText": "打开朋友发来的邀请卡就能报名",
        "onSelect": "meetups.openDetail"
      },
      {
        "type": "primary",
        "label": "＋ 发起组局",
        "onTap": "meetups.create"
      }
    ]
  }
};
