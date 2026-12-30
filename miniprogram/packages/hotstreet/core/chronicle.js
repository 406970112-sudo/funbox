'use strict'
const stories = [
  [
    '半圈油门',
    '阿燃把改装铺的最后一块招牌押进擂台。赢了，老街的夜班车就有地方修了。',
    [
      [7, 1, '我送过的急件里，你的挑战书最慢。', '下回我亲自送。现在，试试起步。'],
      [2, 3, '招牌我替你挂。先让我看看地脚稳不稳。', '别松手啊，我得靠你试试刹车。'],
      [1, 5, '上回你抢了半拍，这次听锣。', '这回听你的。锣响，我只拧半圈。'],
    ],
    '天没亮，门口已排了三辆送货车。阿燃在旧招牌背面补了四个字「夜里也修」。',
  ],
  [
    '一丈青台',
    '师父留下一本缺了末页的腿谱。青岚想把今晚的压轴，改成自己写的那一段。',
    [
      [5, 0, '我来替你摔最后那一下。', '替我看着点，哪一脚落得重了。'],
      [6, 2, '脚下空了，还能再借哪一分力？', '檐下那只燕子，刚教了我。'],
      [15, 5, '锣鼓经上没这两拍，我怎么接？', '看我袖口。收住的那一瞬，你亮相。'],
    ],
    '台下静了两拍，才响起满堂彩。青岚合起腿谱，夹进一张写满两个人名字的戏单。',
  ],
  [
    '一钩千斤',
    '老吊机明天拆。铁墩和工友打了个赌，今晚不靠机器，也能把老铜钟挂上去。',
    [
      [12, 3, '挂钟的绳结，我得亲手验一遍。', '来，先拿我的腰带试。'],
      [14, 4, '我赌一匹好马，横着抬省力。', '我赌一笼包子，贴紧了省力。'],
      [6, 2, '钟身这么重，落地可不能响。', '那就借你的脚步，教我怎么卸劲。'],
    ],
    '第一声开工钟响时，铁墩已经睡着了。枕头底下压着个信封，里面是老吊机的铜铭牌。',
  ],
  [
    '城里第四拍',
    '霓星要录一支只属于这座城的舞曲。她收起合成器，带着旧采样机去找声音。',
    [
      [11, 1, '鞋底磨地板，这声也值得录？', '值得。再滑半步，别踩在鼓上。'],
      [0, 3, '排气管刚换，离远点。', '近一点才听得见你松油门。'],
      [15, 5, '我这张脸一换，底下可要叫好。', '等的就是那一声。给我留两拍。'],
    ],
    '整条街都在跟着跺脚。霓星摘下耳机，把推子拉到零，第四拍依旧准得很。',
  ],
  [
    '风雪回音',
    '白夜在结冰的电台里听到一串求救码。信号来自三年前，地点却在今天的赛场。',
    [
      [12, 3, '我带人走水路，你打算怎么走？', '先听回声。最短的路未必最快。'],
      [7, 4, '雪线上的电池我来送，赶得上吗？', '我替你开道。别踩白色的雪壳。'],
      [14, 2, '那晚是我按的电台。你还记得暗号？', '三短，一长。最后那声是报平安。'],
    ],
    '老电台终于听到迟了三年的回信。白夜把新电池放回木盒，在盒盖上留了自己的呼号。',
  ],
  [
    '落地有声',
    '片尾字幕又漏了烛影的名字。她借来三架摄影机，决定亲手拍一场不剪的长镜头。',
    [
      [10, 1, '需要我替你把钢索藏起来吗？', '让它入镜。还有拉着它的那双手。'],
      [1, 0, '你落地的声音，比台上还轻。', '这次我要让最后一排也听见。'],
      [13, 5, '剑到你眼前，我会停一寸。', '留半寸就行。镜头在我身后。'],
    ],
    '银幕上，她从屋脊滚落，又站起来。字幕停在她拍掉膝上尘土的那一格。领衔主演，烛影。',
  ],
  [
    '空碗下山',
    '玄岳带着一只空碗下山化缘。山上小徒弟想知道，一掌到底能接住多少东西。',
    [
      [9, 0, '碗端平，药汤可烫。', '多谢。洒一滴，算我输。'],
      [2, 3, '能接住我，就装得下这一码头。', '施主，先把靴子里的沙倒了。'],
      [8, 2, '我这肘，从来没人敢伸手接。', '那就让一步，等它自己停。'],
    ],
    '小徒弟端详空碗，里面只有一片雪。玄岳替他把掌心托高了些，等它化完。',
  ],
  [
    '逆风急件',
    '雷雀接了个没写地址的急件。收件人一栏画着一只正在往回飞的燕子。',
    [
      [0, 1, '又把后视镜震掉了？', '拆来照路了。你别总跟在我后面。'],
      [4, 2, '过山口要掉两次头，刹得住吗？', '第二个弯不用刹，我借风。'],
      [5, 5, '寄件人说，到了记得回个身。', '回身可以。签收的时候别眨眼。'],
    ],
    '她一回头，骑手们全站在台阶上。包裹里是一只新后视镜，镜背刻着「领队，慢点」。',
  ],
  [
    '拳馆夜课',
    '拳馆的孩子们只爱看赤隼出肘。他把沙袋搬到街口，想教他们看懂出肘之前的半步。',
    [
      [11, 4, '我的舞步可不跟着拍子走。', '那最好。让我看看你的肩。'],
      [6, 2, '脚扎了根，怎么挪这半步？', '先把根借给我。'],
      [2, 3, '贴这么近还敢抬膝？', '你松手的一瞬，就够了。'],
    ],
    '回到拳馆，沙袋稳稳地挂着。地上多了二十几双小脚印，每一双都往前挪了半步。',
  ],
  [
    '医者三针',
    '药铺闹水，素问只找到三枚旧银针。她追着三个最爱逞强的老病号，挨个复诊。',
    [
      [14, 4, '能上马，就不算伤。', '先把左手从腰上拿开。'],
      [13, 0, '我换左手持剑，算遵医嘱吗？', '算一半。右肩放下去。'],
      [0, 1, '我今天真没带钱。', '修好药柜的抽屉，诊金就清了。'],
    ],
    '抽屉又能顺畅地拉开了。素问把三枚针收好，给门外那三个家伙一人盛了碗热汤。',
  ],
  [
    '空白王牌',
    '墨爵收到三张空白扑克牌。每赢一局，就有一张浮出旧戏院的座位号。',
    [
      [3, 1, '我把拍子打乱，看你怎么藏牌。', '看好左手。这次我说真的。'],
      [5, 3, '袖口那张，开拍前就露角了。', '那是给摄影师的票。'],
      [15, 5, '最后一张在我面具背后。猜哪一面？', '两面都有。我给你留了两个座。'],
    ],
    '第一排正中坐着当年教他洗牌的老人。墨爵第一次没藏好手心的汗，老人第一个鼓掌。',
  ],
  [
    '倒着看海',
    '汐音最喜欢的练舞场快被潮水淹没了。趁地面还干，她约老朋友跳完一支倒立舞。',
    [
      [7, 4, '追得上我的轮子吗？', '你跑直线，我抄个圆。'],
      [8, 0, '倒着看人，分得清左右吗？', '分不清，反正两边都能踢。'],
      [3, 1, '最后一段没低音，脚怎么落？', '我用手落地。你听响就行。'],
    ],
    '潮水盖过最后一圈粉笔线。对岸桥底，一排球鞋已经排好，给她留出了正中间的位置。',
  ],
  [
    '水线之内',
    '消防队开放日，陆峥打算一个人扛完三段水带。老搭档们商量好，轮流给他添点难。',
    [
      [2, 3, '这卷管子，你打算硬拖？', '给我个支点。就你这双靴子。'],
      [4, 2, '零下十度，阀门拧几圈？', '开小口，让水一直走。'],
      [9, 0, '左肩又抬不起来了吧？', '行，你赢了我就带个搭档。'],
    ],
    '演练开始时，陆峥把水枪交到新队员手里。自己往后退了一步，稳稳扶住他的肩。',
  ],
  [
    '一寸花期',
    '蔷薇收到了退役前最后一次表演赛邀请。她想用一把没有电线的旧花剑，重新学会得分。',
    [
      [10, 1, '刺穿这张牌，算你一分。', '四个角。我要四分。'],
      [1, 0, '我的水袖可不算有效部位。', '我等你落地的那一刻。'],
      [5, 5, '今天没有裁判替你亮灯。', '听剑尖。碰到你，声音会变。'],
    ],
    '最后一剑停在对方胸前。蔷薇把剑收进旧盒，换上新写的名牌「少年班教练」。',
  ],
  [
    '无鞍长路',
    '苍野的马不愿再过那座旧桥。他牵着缰绳步行进城，找三个懂得借力的朋友请教。',
    [
      [6, 2, '缰绳拉得越紧，它退得越远。', '好，我也试试空手接你一掌。'],
      [12, 3, '桥板会晃，你得跟着它走。', '像骑马那样？来，撞我一下。'],
      [2, 4, '过桥摔，最难的是哪一下？', '是摔完了，还能扶你站稳。'],
    ],
    '天亮后，苍野先迈上桥，手里没牵绳。身后响起四下熟悉的蹄声，一步比一步近。',
  ],
  [
    '借一张脸',
    '绯伶每换一张脸，台下就多一声喝彩。偏偏今天，她想演一个从没戴过面具的人。',
    [
      [10, 0, '空手登台，你拿什么叫人看？', '先把你袖子里那朵花借来。'],
      [3, 1, '你不换脸，我怎么知道哪里起鼓？', '看我的眼睛。笑的时候就起。'],
      [1, 5, '今晚给你留了两拍。要换几张？', '一张都不换。你陪我唱完。'],
    ],
    '锣声落了，绯伶朝台下笑了笑。散场后，有个小姑娘请她签名，叫的是她自己的名字。',
  ],
]
const { getAccessToken, getStoredUser } = require('../../../utils/auth')
function shelfKey() {
  const prefix = 'hotstreet.tales.v1.'
  try {
    if (!getAccessToken()) return prefix + 'guest'
    const id = getStoredUser()?.id
    if (id) return prefix + 'user:' + id
  } catch {}
  return ''
}
const gaze = [
  0.66, 0.596, 0.37, 0.4, 0.647, 0.431, 0.612, 0.567, 0.59, 0.568, 0.36, 0.26, 0.39, 0.55, 0.56, 0.66,
]
const colors = [
  '#ff8653',
  '#83e5d2',
  '#ffad61',
  '#f6a8fe',
  '#99d1ff',
  '#ff937f',
  '#ffcf7c',
  '#ffdd66',
  '#fc9065',
  '#9ede88',
  '#ffa2c9',
  '#77e1ed',
  '#6cd1ff',
  '#ffabc0',
  '#86e9ce',
  '#ff8c87',
]
function load(shelf) {
  if (!shelf) return {}
  try {
    const saved = wx.getStorageSync(shelf)
    if (saved && typeof saved === 'object' && !Array.isArray(saved)) return saved
  } catch (e) {}
  return {}
}
function save(all, shelf) {
  if (!shelf || shelf !== shelfKey()) return false
  try {
    wx.setStorageSync(shelf, all)
    return true
  } catch (e) {
    return false
  }
}
function fresh(id, level, all) {
  const key = id + '_' + level,
    record = all[key] || {}
  return {
    id,
    key,
    level,
    next: [0, 1, 2].includes(record.next) ? record.next : 0,
    badges: record.badges & 7,
    cleared: !!record.cleared,
    chain: record.chain || 0,
    loss: false,
    trial: 0,
  }
}
function plan(run, list, engine, records) {
  const { id, next: n, level } = run,
    [title, intro, cast, end] = stories[id],
    i = Math.min(2, n),
    [target, sky, speech, answer] = cast[i],
    h = list[id],
    r = list[target]
  const goal = h.table[i]
  const rivals = cast.map(([v, k], j) => ({
    id: v,
    name: list[v].name,
    arena: engine.stageNames[k],
    stage: k,
    shift: Math.round(50 - gaze[v] * 205),
    mark: !!(run.badges & (1 << j)),
    won: j < n,
    now: j === n,
  }))
  const flip = gaze[id] < 0.5 ? -1 : 1,
    focus = Math.max(gaze[id], 1 - gaze[id]),
    zoom = Math.round(Math.max(104, 69 / focus))
  return {
    flip,
    zoom,
    volume: ('0' + (id + 1)).slice(-2),
    hero: id,
    who: h.name,
    job: h.job,
    style: h.style,
    trait: h.trait,
    name: title,
    intro,
    end,
    sky,
    speech,
    answer,
    rivals,
    level: engine.levels[level],
    color: colors[id],
    step: n,
    active: i,
    letter: ['壹', '贰', '叁'][i],
    cleared: run.cleared,
    complete: n === 3,
    tries: run.trial,
    badges: rivals.filter((v) => v.mark).length,
    target,
    opponent: r.name,
    opJob: r.job,
    hint: r.trait,
    place: engine.stageNames[sky],
    targetMove: goal[1],
    key: goal[0],
    last: run.summary || '',
    loss: run.loss,
    streak: run.chain || 0,
    notSaved: !!run.notSaved,
    total: new Set(
      Object.keys(records)
        .filter((k) => records[k] && records[k].cleared)
        .map((k) => k.split('_')[0]),
    ).size,
  }
}
function bout(run, page) {
  if (run.next === 3) throw Error('列传已通关')
  run.trial++
  return {
    story: true,
    round: run.next + 1,
    hp: [100, 100],
    power: [run.next === 2 ? 65 : 35, 35],
    goal: page.targetMove,
    got: false,
  }
}
function settle(run, msg, records, shelf) {
  if (
    !msg.card ||
    msg.card.round !== run.next + 1 ||
    msg.card.line[0] !== run.id ||
    run.next >= 3 ||
    msg.card.line[1] !== stories[run.id][2][run.next][0]
  )
    return false
  run.loss = msg.winner !== 0
  run.summary =
    (run.loss ? (msg.winner === 1 ? '落败' : '平局') : '胜出') +
    '   ·   ' +
    msg.card.hits[0] +
    ' 连击   ·   ' +
    msg.card.lost[1] +
    ' 伤害' +
    (msg.card.mark && !run.loss ? '   ·   获得招印' : '')
  if (run.loss) return true
  if (msg.card.mark) run.badges |= 1 << run.next
  run.next++
  if (run.next === 3) run.cleared = true
  run.chain = Math.max(run.chain, msg.card.hits[0])
  records[run.key] = { next: run.next % 3, badges: run.badges, cleared: run.cleared, chain: run.chain }
  run.notSaved = !save(records, shelf)
  return true
}
module.exports = { shelfKey, load, fresh, plan, bout, settle }
