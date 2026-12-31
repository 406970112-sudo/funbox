// 这里只定义渲染和交互。名称、定价、期限、可售范围以当前账号的服务端目录为准。
const looks = [
  ["sakura","frame","动态头像框","#e05387","细金枝绕着珍珠和樱花，花瓣落下时粉晶轻摆。",false],
  ["cloud","bubble","聊天气泡","#2874db","把一朵蓬松的云送给牌友，云后藏着一颗小太阳。",false],
  ["luna","entry","入场动画","#5143c7","弯月升起，流星划过夜空，一对喜鹊飞来接你入座。",false],
  ["aqua","frame","头像框","#468ef8","贝壳捧着珍珠，金色海星垂在浪尖。",false],
  ["sky","nick","昵称颜色","#1173c4","海蓝色的昵称，签名下翻起一层层细浪。",false],
  ["bunny","card","个人名片","#8f54b8","云瀑流过月宫，玉兔在桂花树下眨了眨眼。",false],
  ["bloom","win","获胜特效","#cb4a63","花束伴着金色光带旋转，粉色花瓣洒向本场榜首。",false],
  ["sun","frame","头像框","#e47917","一片糖渍橙子，点缀鲜嫩的叶子和小气泡。",false],
  ["aurora","frame","动态头像框","#5964cc","蓝紫色极光沿银边流动，冰晶一颗颗亮起。",false],
  ["sweet","bubble","聊天气泡","#c83673","草莓酱浇上松软的蛋糕，撒一把彩糖。",false],
  ["leaf","nick","昵称颜色","#0d856d","雨后发芽的新叶，围住一枚清新的青绿色签名。",false],
  ["rose","card","个人名片","#9c334e","折起信封的边角，留一束玫瑰和一行落款。",false],
  ["gold","win","获胜特效","#ce7412","午夜钟声响起，金色烟火在钟楼上空依次绽开。",false],
  ["koi","frame","动态头像框","#d84a29","双鱼一前一后，沿着镂金水纹追逐。",false],
  ["jelly","bubble","聊天气泡","#045b92","玻璃水缸中浮漂轻晃，细小的水泡向上游。",false],
  ["flight","entry","入场动画","#bd3931","螺旋桨小飞机穿过云层，拖出一条弧形航迹。",false],
  ["bamboo","frame","头像框","#257045","圆圆的熊猫耳朵，配上青竹和一位爱爬树的小伙伴。",false],
  ["prism","nick","昵称颜色","#6d36bd","双层霓虹描边，左右声波随节奏跳动。",false],
  ["postcard","card","个人名片","#026d8d","把椰林、灯塔和浪花，装进一张旅行登机牌。",false],
  ["volcano","win","获胜特效","#ce4812","山体震动，熔岩迸发，火星与岩块冲出火山口。",false],
  ["orbit","frame","动态头像框","#5446cf","两颗小行星沿金色星轨擦肩而过。",false],
  ["soda","bubble","聊天气泡","#aa3c11","一根双层果汁冰棍，配上新鲜橙片和木棒。",false],
  ["dive","entry","入场动画","#1358b0","潜入阳光照亮的海底，跟着小丑鱼从气泡中登场。",false],
  ["nimbus","frame","头像框","#33759f","洁白羽翼托起金色光环，羽尖镶着薄荷绿心形宝石。",false],
  ["crown","nick","昵称颜色","#99510a","烫金字印在深色绶带上，两端嵌入金色铆钉。",false],
  ["forest","card","个人名片","#337827","翻开森林手账，一座蘑菇小屋藏在草地里。",false],
  ["castle","win","获胜特效","#c13c75","奶油蛋糕从舞台升起，糖果和纸屑向两边喷发。",false],
  ["phantom","frame","动态头像框","#562c96","黑猫趴在南瓜灯上眨眼，月牙下的星坠轻轻摇摆。",false],
  ["cocoa","bubble","聊天气泡","#854423","拿一块刚出炉的黄油饼干，印上小熊的脚印。",false],
  ["parade","entry","入场动画","#14715a","雪橇滑过山脊，驯鹿踏起雪花，留下一份惊喜。",false],
  ["clock","frame","头像框","#644325","黄铜齿轮咬合，金色细沙封存在玻璃沙漏里。",false],
  ["stamp","nick","昵称颜色","#b1342d","一枚朱砂印落在纸上，姓名两边印出云纹。",false],
  ["ice","card","个人名片","#275f9b","冰屋与极光组成一张雪国纪念票，还有企鹅作伴。",false],
  ["cup","win","获胜特效","#6541a9","聚光灯交错扫过领奖台，奖杯落座，星光围成桂冠。",false],
  ["clover","bubble","聊天气泡","#087464","像素游戏里的对话框，小小飞行员随时待命。",false],
  ["grotto","entry","入场动画","#5531aa","咒印依次点亮，星门旋转，水晶从幽蓝涡流中升起。",false],
  ["skater","entry","入场动画","#423cbb","飞越星环，小小飞行员沿着轨道加速俯冲。",false],
  ["spring","frame","动态头像框","#df3332","灯笼微晃，金色流光绕过头像。",true],
  ["lucky","bubble","聊天气泡","#d62f27","每一次问候，都有招财猫相伴。",true],
  ["fortune","entry","入场动画","#e94528","灯笼点亮，金币像小雨一样落下。",true],
  ["dragon","win","获胜特效","#bf4720","巨龙追逐明珠，金鳞掠过云海，掀起一道金色浪潮。",true],
  ["set","set","整套装扮","#d83729","集齐头像框、气泡、入场动画和获胜特效。",true],
].map(([id, slot, kind, color, desc, limited]) => ({
  id, group: "look", slot, kind, desc, limited, color, art: slot, code: id,
}));

const extras = [
  ["skin-paws","paws","喵喵下楼","游戏装扮","星光拖尾、星星围巾和一只戴皇冠的小猫。","左右轻点，看看小猫跳跃时的星光。",""],
  ["skin-paws-spring","paws","喵喵下楼","游戏装扮","飞行帽小猫、樱花跳台和随风散开的花瓣，落地时绽放一朵花。","轻点助跑，飞过三层樱花跳台。",""],
  ["skin-fishing","fishing","悠闲钓鱼","游戏装扮","极光钓场、金龙鱼竿外观和极地鱼缸背景。","轻点水面，切换钓场和鱼缸。",""],
  ["skin-fishing-ocean","fishing","悠闲钓鱼","游戏装扮","把鱼缸变成海底展厅，珍藏鱼获在气泡中游动，附带独立展签。","轻点水下展厅，轮换三种珍藏鱼获。",""],
  ["skin-panda","panda","熊猫咚咚","游戏装扮","暖红披风和金色星芒击打特效。","轻点竹竿，让飞侠换边。",""],
  ["skin-panda-fete","panda","熊猫咚咚","游戏装扮","挂起灯笼，挥动竹竿点燃烟花。连击时多束烟花同时绽放。","连续轻点，点亮三束烟花。",""],
  ["skin-zombie","zombie","僵尸大作战","游戏装扮","先遣队的荧光护盾和冰蓝武器外观。","轻点街道，触发冰蓝光束。",""],
  ["skin-zombie-fire","zombie","僵尸大作战","游戏装扮","突围小队的疾跑姿势、火焰弹道、命中爆破和烟尘特效。","轻点发射，试看命中后的火焰冲击。",""],
  ["skin-joker","joker","小丑牌","游戏装扮","星月牌背、午夜桌布和出牌光效。","轻点舞台，试看翻牌动画。",""],
  ["skin-joker-ace","joker","小丑牌","游戏装扮","剧院红幕、烫金扇形发牌和四张王牌依次亮相的收尾动画。","轻点揭幕，翻出四张王牌。",""],
  ["skin-sichuan","sichuan","四川麻将","游戏装扮","碧玉牌背、鎏金胡牌特效和专属报牌语音。","轻点牌桌，试看胡牌特效。",""],
  ["skin-sichuan-ice","sichuan","四川麻将","游戏装扮","冰晶牌背和雪花胡牌印记，七对成牌时最后一张滑入手中。含男声报胡。","轻点摸入最后一张，体验七对胡牌。",""],
  ["skin-gomoku","gomoku","五子棋","游戏装扮","暖枫木棋盘、白玉棋子和落子光圈。","轻点棋盘，试看落子效果。",""],
  ["skin-gomoku-bloom","gomoku","五子棋","游戏装扮","花瓣棋子，五子相连时枝头开花，落樱飘过棋盘。","轻点落下最后一子，点亮连珠花枝。",""],
  ["skin-xiangqi","xiangqi","中国象棋","游戏装扮","云纹棋盘、浮雕棋子和行棋余晖。","轻点棋盘，试看行棋效果。",""],
  ["skin-xiangqi-seal","xiangqi","中国象棋","游戏装扮","黑漆金线棋盘、金边棋子和朱砂将军印，进车时留下金色轨迹。","轻点进车将军，再点一次复位。",""],
  ["skin-junqi","junqi","军棋","游戏装扮","深蓝战术沙盘、金边军旗和交战光效。","轻点沙盘，试看交战效果。",""],
  ["skin-junqi-scan","junqi","军棋","游戏装扮","暗棋专属雷达沙盘，翻开时扫过电波，军衔逐个显现。","轻点任一暗子翻开，试看扫描动效。",""],
  ["tool-notebook","notebook","笔记本","樱花封面","为生活笔记本换上樱花封面，保留所有笔记和标签。","轻点封面，切换笔记本和清单。",""],
  ["tool-notebook-trip","notebook","笔记本","行程打卡","给笔记本换上旅行封面，勾选置顶清单后盖上旅行印章。","轻点行程逐项打卡，集齐三枚印章。",""],
  ["tool-ledger","ledger","人情簿","新春皮肤","更换人情簿首页配色和汇总卡片。","轻点卡片，隐藏或显示收支金额。",""],
  ["tool-ledger-people","ledger","人情簿","亲友往来","按好友归集收礼与送礼，按时间查看往来记录和小计。","轻点头像切换好友，查看不同的往来明细。",""],
  ["tool-meetup","meetup","好友组局","组局邀请函","本场组局可重复查看邀请函，不会自动发送。","轻点邀请函，查看报名情况。","场"],
  ["tool-meetup-picnic","meetup","好友组局","野餐邀请函","草地野餐主题邀请函，展示本场组局安排和备注。本场可重复查看，不会自动发送。","轻点邀请函，查看报名情况。","场"],
  ["tool-poster","poster","战绩海报","专属海报","在本场战报中挑选风格，三款经典模板仍免费。","","场"],
  ["tool-year","year","年度报告","年度数据报告","回顾所选年度的组局足迹、对局成绩和常玩游戏。","轻点报告，翻看年度足迹。","年"],
  ["tool-year-rank","year","年度报告","年度对局报告","为所选年度的棋友对局制作领奖台，按游戏回顾常玩好友与对局次数。","轻点领奖台，切换五子棋、象棋和军棋。","年"],
  ["pass-week","week","个人装扮","装扮体验卡","常驻头像框（含动态款）、聊天气泡和昵称颜色任意换。","",""],
  ["pass-month","month","个人装扮","装扮体验卡","全部常驻个人装扮，含动态头像框、入场动画、个人名片和获胜特效。","",""],
].map(([id, key, app, kind, desc, hint, unit]) => {
  const group = id.startsWith("pass-") ? "pass" : id.startsWith("skin-") ? "games" : "tools";
  return { id, group, key, app, kind, desc, hint, unit, code: id, art: group === "games" ? "game" : "tool" };
});

const room = require("../../utils/atelier-room");
const tables = room.themes.slice(1).map(({ id, deck, effect, track, audio }) => ({
  id: "room-" + id, group: "themes", kind: "房间主题", code: String(id), art: "table",
  desc: deck + "牌背 · " + effect + "开场 · " + track + "配乐", deck, effect, track, audio,
}));
const gifts = room.gifts.map(({ showKey, line, wish }) => ({
  id: "gift-" + showKey, group: "gifts", kind: "全桌礼物", code: showKey, art: "gift", desc: line, wish,
}));

const friend = {
  id: "gift-friend", group: "social", code: "friend", art: "box", kind: "好友礼物",
  desc: "送出一份带祝福的礼盒。好友可在收到的礼物里拆开查看。"
};
const metadata = [...looks, ...extras, ...tables, ...gifts, friend].map(item => ({
  ...item, preview: item.id === "gift-friend" ? "points/gift.png" : "atelier/preview-" + (item.group === "themes" ? "table-" + item.code : item.id) + ".jpg",
}));
module.exports = metadata;
