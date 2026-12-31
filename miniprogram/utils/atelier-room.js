// Display values only. The room service checks the confirmed price when the host starts.
const data=[
 ['默认经典',0,'经典蓝桌','常驻免费','points/battle-cards.png','2244ac 5399fb 3851ca aacfff','悠闲时光','three-card/teahouse.mp3'],
 ['国风茶馆',30,'竹影松烟','清风拂竹','theme-covers/qingming.jpg','052e31 c2eee0 1b695d f4d599','茶馆小调','sichuan/teahouse.mp3'],
 ['夏日海滩',30,'椰林浅湾','浪花涌岸','paws/sky5.jpg','0f6389 86efef 009eab fff0aa','午后冲浪','paws/bg5.mp3'],
 ['赛博朋克',50,'霓虹天际线','超频脉冲','paws/sky7.jpg','160d38 fd69c6 332981 54faff','蘑菇夜灯','paws/bg7.mp3'],
 ['皇家宫殿',50,'鎏金丝绒','王冠加冕','three-card/dealer-crown.png','290d1d e38f64 7f1230 ffe4a1','橘色沙丘','paws/bg3.mp3'],
 ['新春财神',68,'长街灯市','烟花迎福','theme-covers/new-year.jpg','470e18 ff8141 bd2426 ffdd7b','花见小径','paws/bg1.mp3'],
 ['星空宇宙',88,'黄铜星盘','群星入轨','paws/sky9.jpg','080e38 b799ff 272c73 fbe4a7','绕星一圈','paws/bg9.mp3'],
 ['锦鲤莲池',88,'流金碧水','双鲤逐珠','fishing/clay11.jpg','032c36 68edc2 05665e ffe49a','茶馆小调','sichuan/teahouse.mp3'],
 ['深海鲸歌',68,'珊瑚海沟','蓝鲸浮游','fishing/clay5.jpg','021638 54e9fa 0c427d b2feff','绕星一圈','paws/bg9.mp3'],
 ['樱落富士',50,'花见鸟居','落樱成阵','paws/sky1.jpg','491e46 ffd0d7 94406c ffe5bb','花见小径','paws/bg1.mp3'],
 ['极光雪境',68,'冰晶棱镜','极光降雪','paws/sky8.jpg','071533 7cffcf 195497 d1ffff','蘑菇夜灯','paws/bg7.mp3'],
 ['糖果王国',30,'奶油糖霜','甜心派对','paws/sky2.jpg','772654 ffe3c0 e95f90 fff2ac','午后冲浪','paws/bg5.mp3'],
 ['沙海秘宝',88,'日轮神殿','流沙启封','paws/sky3.jpg','371a2b ffb557 a34522 ffea8c','橘色沙丘','paws/bg3.mp3']
]
const themes=data.map(([name,price,deck,effect,cover,colors,track,audio],id)=>{
 const [dark,light,mid,gold]=colors.split(' ').map(c=>'#'+c)
 return {id,name,price,deck,effect,cover,dark,light,mid,gold,track,audio}
})

const gifts = [
  ["boba","请全桌喝奶茶",10,"每人一杯，珍珠双倍！","#ffbd75","#8d3c24","#fde3c1","今天我请客"],
  ["cheers","全桌干杯",20,"叮！为今晚的好牌干杯。","#ffdb61","#913614","#ffdf89","干杯！"],
  ["pot","豪华火锅局",30,"麻辣翻滚，刚好开涮。","#ff8158","#871922","#ffc4ac","开锅啦"],
  ["sky","全场烟花秀",50,"三重烟花，点亮整座城。","#c691ff","#33216d","#dad4ff","好戏开场"],
  ["yacht","豪华游艇",88,"载着全桌好友，追一场海上落日。","#56edff","#075395","#cdf2ff","一起出海"],
  ["lion","新年舞狮",100,"醒狮采青，给全桌拜年！","#ffb346","#9c190c","#ffd9b6","醒狮献瑞"],
  ["park","全场嘉年华",168,"一起坐上摩天轮，去看最美的夜景。","#ff89bf","#5533a2","#ffe1ef","今夜不散场"],
  ["roses","玫瑰花海",38,"花瓣飘落，为每位牌友送上玫瑰。","#ff93aa","#992e62","#ffdde7","花开满桌"],
  ["koi","锦鲤跃龙门",66,"双鲤跃出碧波，把好运带上桌。","#79efda","#006561","#cefbef","好运连连"],
  ["cat","星河喵喵",128,"星河穿梭，小猫为全桌摘星。","#b2acff","#40349d","#e2dcff","摘星送给你"],
  ["wishes","万盏天灯",188,"让写着大家名字的灯飞向满月。","#ffbd64","#513475","#ffe8c7","愿好事成双"],
  ["crown","王者加冕",288,"红毯展开，全桌牌友一起加冕。","#ffd675","#62347c","#fce4ac","这桌，都是王者"]
].map(([showKey,name,price,line,color,shade,light,wish],id)=>({
  id,showKey,name,price,line,color,shade,light,wish,src:"atelier/preview-gift-"+showKey+".jpg"
}));
module.exports = { themes, gifts };
