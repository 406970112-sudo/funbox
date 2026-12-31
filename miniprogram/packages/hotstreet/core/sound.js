// No recordings or external media. All transients are made at the hardware sample
// rate. Noise excites damped resonances; changing pressure shapes each attack.
const sfx=(()=>{
  let ac=null,bus=null,volume=null,on=true
  const live=new Set()
  const {min,max,random}=Math
  let primed=false
  function unlock(warm=false){
    if(!on)return
    try{
      if(!ac||ac.state==='closed'){
        if(typeof wx==='undefined'||!wx.createWebAudioContext)return
        ac=wx.createWebAudioContext()
        primed=false
        stopWarm()
        rate=ac.sampleRate||44100
        bank.clear()
        volume=ac.createGain()
        volume.gain.value=.77
        bus=ac.createGain();bus.gain.value=.83;bus.connect(volume);volume.connect(ac.destination)
      }
      if(warm)return
      if(!primed){
        // Prime Safari within the gesture, even if this tap only opens the game.
        const source=ac.createBufferSource()
        source.buffer=ac.createBuffer(1,4,ac.sampleRate)
        source.connect(bus);source.onended=()=>source.disconnect();source.start(0);primed=true
      }
      if(ac.state==='suspended'||ac.state==='interrupted')ac.resume && ac.resume()
    }catch{/* Audio can be unavailable in embedded previews. */}
  }
  function enable(value){
    on=!!value
    if(on)unlock()
    else stopWarm()
    if(!ac||!volume||ac.state==='closed')return
    const now=ac.currentTime
    volume.gain.cancelScheduledValues(now)
    volume.gain.setValueAtTime(volume.gain.value,now)
    volume.gain.linearRampToValueAtTime(on ? .77:0,now+.008)
    if(!on)for(const s of live)try{s.stop(now+.009)}catch{}
  }
  const timbre=[.99,1.087,.79,1.04,1.17,1.10,.835,1.145,.846,1.24,1.046,1.12,.901,1.22,.772,1.06]
  const kicks=new Set(['highKick','sideKick','knee','leap','follow','sweep','whirl','skyDance','sickle','fan',
    'boot','breaker','shuffle','upbeat','skate','crest','crane','harbor','vanish','ascent','heel','plow','quickHeel','flashHeel','spark','bolt',
    'shin','teep','lotus','craneHeel','cane','reveal','spinHeel','flare','tread','pistonHeel','pointe','floret','stirrup','saddle','lotusStep','lantern'])
  function describe(e,id){
    if(e.type==='latch')e={...e,type:'block',armor:true};
    if(e.type==='untie')e={...e,type:'block',perfect:true};
    if(e.type==='repel')e={...e,type:'dash'};
    if(e.type==='skim')e={...e,type:'block',perfect:true};
    if(e.type==='evade')e={...e,type:'dash',slip:true};
    if(e.type==='trait'&&e.effect==='detonate')e={...e,type:'hit',heavy:true,special:true,last:true,move:'cash'}
    const {type,heavy,special,move}=e
    if(type==='whiff'&&e.super)return // the same tick also issues a super
    // The five authored strokes take precedence over character and move aliases.
    const stroke=Number.isInteger(e.stroke)&&e.stroke>=0&&e.stroke<5?e.stroke:-1
    const kick=e.branch==='slip'?[1,3,4,5,7,11,12].includes(id):e.branch==='repel'?[1,5,7,8,11].includes(id):stroke>=0?stroke>=3:e.branch==='plummet'?[1,2,3,4,5,8,11,12,15].includes(id):e.branch==='rail'?[1,3,4,5,7,8,11].includes(id):e.branch==='anti'&&[1,4,7,11,15].includes(id)||e.branch==='air'&&[1,5,7,8,11,15].includes(id)||e.branch==='sprint'&&[1,5,7,11].includes(id)||kicks.has(move)||id===11&&special||move==='razor'||move==='clinch'||move==='inside7'
    const swift=id===1||id===5||id===7||id===9||id===11||id===13||id===15,stone=id===14||id===6||id===2||id===8
    const end=e.super&&e.last,fast=(e.count||0)>1&&!e.last
    const span=type==='surge'?.35:type==='rebound'?.437:type==='break' ? .32:type==='burst' ? .485:type==='ko' ? .74:type==='super' ? .45:type==='hit'?(end ? .55:fast ? .146:heavy ? .32:stroke===0 ? .165:.217):
      type==='block'?(e.armor ? .235:e.perfect ? .274:heavy ? .201:.139):type==='whiff'?(special ? .26:heavy ? .199:.143):type==='dash' ? .22:(type==='land'||type==='tech') ? .29:type==='stopStep'?.165:type==='foot'?.094:type==='takeoff'?.17:type==='exchange'?.16:type==='ritual'?.325:0
    if(!span)return
    // Only a confirmed final hit gets the release. Guard, armour, an earlier
    // contact and the ordinary super keep their own short, familiar sounds.
    const apex=e.apex===true&&(type==='super'||type==='hit'&&end)
    const key=id+':'+type+':'+(apex?'apex':variant(e,kick,fast,end,stroke))
    return {key,e,id,stroke,kick,swift,stone,end,fast,span,apex,pitch:timbre[id]??1}
  }
  function render({e,id,stroke,kick,swift,stone,end,fast,span,pitch,apex},rate){
    const {type,heavy,special,move}=e
    const {PI,min,max,exp,sin,cos,random}=Math,turn=PI*2
    const length=Math.ceil(span*rate),out=new Float32Array(length)
    const vary=(.984+.032*random())*pitch,sr=turn/rate
    let n=1+(random()*2147483645|0)
    // Sweepable two-pole bandpass. A noise impulse with a steep edge makes the
    // crisp glove snap, a slower one gives the air displaced by a swinging leg.
    function noise(at,dur,from,to,level,attack=.001,band=.66){
      let start=~~(at*rate),num=~~(dur*rate),last=min(length,start+num)
      let lo=0,mid=0,j=0,slope=(to-from)/num,peak=max(1,~~(attack*rate))
      const decay=exp(-5.75/max(1,num-peak))
      let v=1
      for(let i=start;i<last;i++,j++){
        n^=n<<13;n^=n>>>17;n^=n<<5
        const freq=max(.001,min(.76,(from+slope*j)*sr*vary))
        lo+=freq*mid
        mid+=freq*(n*4.656612873e-10-lo-mid*band)
        let env
        if(j<peak){const w=j/peak;env=w*w*(3-2*w)}
        else env=v*=decay
        out[i]+=level*env*(mid+.19*lo)
      }
    }
    // The pressure pulse lasts just a few cycles. A short asymmetric overtone
    // puts the impact onto small speakers without a sustained pitched tail.
    function body(at,dur,high,low,level){
      const start=~~(at*rate),num=~~(dur*rate),last=min(length,start+num)
      const d=exp(-6.18/num),fall=exp(-24/num)
      let phase=0,amp=1,speed=1
      for(let i=start;i<last;i++){
        phase+=(low+(high-low)*speed)*sr*vary
        const v=sin(phase)
        out[i]+=level*amp*min(1,(i-start)/(rate*.00092))*(v+.48*v*cos(phase)+.17*sin(3.21*phase)*amp)
        amp*=d;speed*=fall
      }
    }
    function swish(power,duration,at=0){
      const peak=duration*(swift ? .38:.34)
      noise(at,duration,swift?470:270,swift?1890:1110,power,peak,.81)
      noise(at+peak*.56,duration*.78,swift?2710:1790,240,power*.51,peak*.49,.87)
      noise(at+peak*.84,duration*.41,3320,1440,power*.21,.004,.92)
    }
    // Short, irregular ionisation snaps and dry fragments follow the impact.
    // Every layer has its own envelope, with no looping or recorded samples.
    function arc(at,power,count){
      for(let j=0;j<count;j++){
        const t=at+.009*j+.004*(j%3)
        noise(t,.016+.013*(j%2),3250+(j*571)%1800,810+380*(j%4),power/(1+.16*j),.00031,.48)
        noise(t+.001,.023,1080,350,power*.56/(1+.24*j),.00045,.56)
      }
    }
    function grit(at,power,count){
      for(let j=0;j<count;j++){
        const t=at+j*.013+j*j*.0018
        noise(t,.061,1160+(j*673)%1810,334,power/(1+.22*j),.00048,.56)
        body(t+.002,.043,449+97*(j%3),114,power*.59)
      }
    }
    // Make the cut-in and its final blow as two self-contained buffers so
    // misses never trigger an impact and the mixer needs no extra voices.
    if(apex){
      const release=type==='hit'
      const boot=id===1||id===7||id===11
      const at=release?.009:stone?.161:swift?.112:.133
      if(!release){
        // Air sucked in through a narrow opening. The breath closes off just
        // before a pressure snap inside the cut-in, leaving room for hit one.
        noise(0,at+.009,480,2040,.225,at*.76,.65)
        noise(.002,at+.005,2380,316,.36,at*.68,.61)
        body(.001,.094,254,90,.186)
        noise(at,.033,3190,803,.32,.00035,.57)
        body(at,.217,stone?219:348,54,.59)
        noise(at,.18,865,157,.375,.0015,.69)
      }else{
        // The edge is short and audible on a phone. A lower, staggered
        // pulse carries the mass while the animation holds on contact.
        noise(0,.036,boot?1830:2990,820,.58,.00032,.6)
        noise(.001,.106,1460,379,.445,.00066,.64)
        body(.0005,.142,boot?232:376,87,.475)
        noise(.004,.178,617,192,.58,.0016,.7)
        body(boot?.021:.014,.334,stone?152:194,51,.73)
        noise(.017,.352,328,110,.665,.003,.63)
        noise(.037,.073,2140,596,.233,.00061,.68)
        body(.056,.35,127,42,.433)
        noise(.108,.38,710,127,.251,.031,.71)
        noise(.18,.348,430,133,.165,.052,.64)
      }
      // Tie the material to the contact edge and let it separate in the
      // decay. No pitches are sequenced or sustained.
      const s=release?1:.7
      switch(id){
        case 0: // Throttle cuts, then the two gloves land almost together.
          noise(at,.196,416,1850,.36*s,.028,.4)
          body(at+.017,.125,337,86,.37*s)
          grit(at+.076,.163*s,6)
          break
        case 1: // Rising silk train, abrupt downward heel and a soft flutter.
          swish(.44*s,.155,at)
          noise(at+.047,.158,3990,437,.22*s,.017,.36)
          if(release){body(.023,.181,241,75,.34);swish(.28,.205,.138)}
          break
        case 2: // Paired fists against timber, planks and loose stone rattle.
          body(at+.007,.277,128,48,.47*s)
          grit(at+.015,.311*s,7)
          if(release){noise(.09,.313,440,74,.52,.01,.41);grit(.224,.193,7)}
          break
        case 3: // The expanding pressure front bounces off the room.
          noise(at,.161,260,1890,.31*s,.023,.33)
          body(at+.042,.194,312,53,.44*s)
          if(release){body(.138,.23,264,56,.326);noise(.143,.29,1470,186,.272,.018,.37)}
          break
        case 4: // Fissure travelling up the column followed by falling shards.
          noise(at,.184,639,4220,.167*s,.042,.18)
          for(let j=0;j<(release?9:5);j++)
            noise(at+.006+j*.009+j*j*.0037,.097,3790-j*213,1750,.167*s/(1+.12*j),.00041,.159)
          break
        case 5: // A close pass by the ear and a reverse elbow.
          noise(at,.119,3208,273,.32*s,.018,.48)
          noise(at+.067,.152,357,2810,.294*s,.033,.58)
          if(release){body(.031,.147,408,86,.41);noise(.107,.136,2510,471,.24,.002,.48)}
          break
        case 6: // Two dry palm slaps sharing one deep chest thud.
          noise(at,.057,1460,388,.442*s,.00043,.44)
          noise(at+.012,.119,1880,521,.447*s,.00074,.369)
          body(at+.028,.21,250,68,.427*s)
          if(release)noise(.112,.36,622,162,.41,.022,.32)
          break
        case 7: // Tight electrical sputter following the knee.
          arc(at,.264*s,8)
          noise(at+.014,.213,954,3480,.17*s,.049,.29)
          if(release){arc(.127,.205,6);arc(.242,.14,4)}
          break
        case 8: // Taut wrap, hard point of the elbow, short padded recoil.
          noise(at,.063,2240,706,.38*s,.00048,.48)
          body(at+.008,.138,408,91,.35*s)
          noise(at+.039,.13,905,147,.37*s,.004,.762)
          if(release)grit(.095,.177,4)
          break
        case 9: // Two tiny sharp taps and a muffled pulse beneath the sleeve.
          noise(at,.089,3800,1850,.125*s,.00036,.113)
          noise(at+.041,.107,2790,1370,.17*s,.00049,.169)
          if(release){body(.124,.189,195,78,.357);noise(.125,.142,901,256,.235,.006,.41)}
          break
        case 10: // Fanned card edges, dry finger snap and the hidden charge.
          for(let j=0;j<6;j++)noise(at+j*.009+j*j*.0019,.043,3540,1180,.23*s,.00058,.51)
          if(release){noise(.07,.049,1879,440,.385,.00057,.51);body(.081,.239,285,51,.38);grit(.09,.144,6)}
          break
        case 11: // Rotating trainer cuts a broad circle through the air.
          swish(.38*s,.141,at);swish(.329*s,.14,at+.09)
          if(release){noise(.121,.264,1140,166,.39,.047,.5);body(.02,.135,277,86,.312)}
          break
        case 12: // Valve clunk, water under pressure, then spray.
          body(at,.092,491,139,.33*s)
          noise(at+.009,.238,485,2270,.312*s,.034,.88)
          if(release){noise(.077,.348,3390,641,.159,.043,.91);noise(.125,.315,812,169,.323,.051,.7)}
          break
        case 13: // Foil flexes and brushes the guard on the lift.
          noise(at,.163,1070,3560,.156*s,.051,.188)
          noise(at+.011,.172,2560,1910,.12*s,.00042,.103)
          if(release)noise(.118,.263,3680,2190,.085,.002,.121)
          break
        case 14: // Leather tackle, weight shifting into a second footfall.
          body(at,.196,252,72,.45*s)
          noise(at+.016,.119,863,133,.49*s,.003,.6)
          grit(at+.062,.18*s,5)
          if(release){body(.147,.266,172,63,.42);grit(.164,.145,5)}
          break
        case 15: // Fold of a long sleeve opening, mask snaps into place.
          swish(.38*s,.187,at)
          noise(at+.06,.066,1910,627,.367*s,.00042,.326)
          noise(at+.077,.137,3021,2350,.108*s,.002,.159)
          if(release)swish(.262,.219,.154)
          break
      }
    }else switch(type){
      case 'ritual':
        // Cloth, leather and small props, with no musical cue.
        if(id===13||id===10||id===9){
          noise(.002,.077,2920,1350,.128,.002,.56)
          if(id===13){body(.032,.235,3116,2890,.059);noise(.01,.241,1870,3870,.116,.038,.88)}
          else if(id===10)for(let j=0;j<4;j++)noise(.019*j,.038,2820,1204,.101,.002,.83)
          else swish(.083,.217,.034)
        }else if([1,5,15].includes(id)){
          swish(.145,.166);noise(.104,.202,1014,410,.116,.024,.74)
        }else if(id===3||id===11){
          body(.02,.148,200,57,.285);noise(.02,.059,2600,411,.146,.001,.5)
          if(e.win)noise(.145,.075,1140,470,.128,.003,.67)
        }else if(id===7||id===4||id===12){
          noise(.016,.193,760,2660,.118,.046,.78);grit(.113,.058,4)
        }else if(stone){
          body(.018,.119,202,81,.214);grit(.012,.187,4)
        }else{
          noise(.005,.092,424,2140,.167,.017,.63);noise(.074,.084,2330,610,.198,.002,.92);body(.073,.071,287,119,.158)
        }
        break
      case 'exchange':exchangeSound(e.heavy,e.air,noise,body);break
      case 'break':
        body(.001,.181,397,86,.43)
        noise(.001,.08,2560,780,.35,.00052,.49)
        noise(.028,.164,930,310,.31,.0019,.62)
        noise(.012,.192,3802,2421,.105,.003,.23)
        grit(.021,.196,8)
        break
      case 'burst':
        // Pinched air in the centre, then a second broad pressure front.
        body(.001,.129,455,87,.43)
        noise(.001,.051,3570,1620,.34,.00056,.54)
        noise(.003,.087,720,3100,.29,.023,.57)
        body(.037,.324,236,48,.67)
        noise(.038,.294,1110,136,.49,.0016,.71)
        noise(.041,.247,3020,570,.24,.003,.57)
        body(.062,.31,162,51,.32)
        noise(.071,.385,468,155,.29,.029,.52)
        noise(.081,.292,1450,3400,.103,.016,.42)
        if(stone)grit(.05,.21,9)
        else arc(.048,.17,8)
        break
      case 'dash':
        if(e.slip){
          noise(.014,.199,2150,321,.136,.037,.85);swish(.18,.108,.067)
          if(e.cancel)noise(.001,.121,3670,1601,.128,.001,.38)
          body(.004,.097,231,86,.142)
          noise(.028,.089,796,210,.125,.014,.8)
          if(e.cancel){body(.011,.154,179,62,.268);grit(.028,.088,3)}
        }
        swish(e.slip?.203:.285,.185)
        noise(.002,.093,680,260,.081,.002,.96)
        noise(.006,.079,2230,880,.039)
        break
      case 'whiff':
        if(stroke>=0){
          // Keep the air gust ahead of the hit and quieter than its dry onset.
          const reach=[.103,.129,.164,.176,.196][stroke]
          swish([.239,.27,.345,.371,.395][stroke],reach)
          if(kick)noise(.012,reach*.76,905,284,.115,.028,.86)
        }else swish(special ? .41:kick ? .36:heavy ? .342:.303,special ? .226:kick ? .174:heavy ? .162:.123)
        if(special)noise(.026,.195,swift?1390:535,187,.083,.052,.42)
        if(id===8&&special){noise(.044,.13,428,182,.23,.036,.55);body(.087,.115,215,74,.19)}
        if(id===9&&special)for(let i=0;i<3;i++)noise(.028+i*.041,.098,1650+340*i,4930,.106,.022,.25)
        if(id===10&&special)for(let i=0;i<4;i++)noise(.002+i*.032,.038,3510,926,.22,.001,.54)
        if(id===11&&special){swish(.29,.165,.085);noise(.033,.134,771,135,.17,.009,.71)}
        if(id===12&&special){body(.009,.127,208,81,.171);noise(.029,.214,368,3570,.235,.047,.77)}
        if(id===13&&!kick){noise(.011,.122,1230,3278,.153,.016,.34);noise(.018,.137,3930,1987,.097,.008,.18)}
        if(id===14&&special){grit(.02,.154,5);noise(.011,.158,570,112,.218,.001,.48)}
        if(id===15){swish(.168,.144,.043);noise(.013,.127,3130,320,.143,.001,.56)}
        if(id===7&&special)arc(.031,.117,4)
        if(id===6&&special)noise(.014,.207,554,138,.28,.081,.68)
        break
      case 'foot':
        if(e.walk){body(.001,.058,heavy?147:205,heavy?68:130,heavy?.066:.028);noise(.006,.051,1510,451,.025,.005,.45);break}
        body(.001,.073,heavy?190:255,heavy?62:119,heavy?.137:.078)
        noise(0,.063,1290,340,.063,.002,.74)
        break
      case 'takeoff':
        swish(.13,.094);body(.002,.09,176,60,.094)
        break
      case 'stopStep':
        body(.001,.093,heavy?149:241,75,heavy?.23:.134)
        noise(.003,.128,2450,654,.135,.003,.66)
        noise(.022,.078,1270,390,.094)
        break
      case 'surge':
        body(.001,.139,264,76,.39);noise(.006,.078,3440,320,.17,.001,.67)
        noise(.009,.235,333,4300,.457,.072,1.27);noise(.068,.179,2068,194,.22,.018,.49)
        body(.074,.201,154,48,.32);noise(.14,.133,695,221,.12,.012,.68)
        break
      case 'rebound':
   body(.001,.237,139,41,.56);body(.015,.131,281,72,.28)
   noise(0,.098,2780,620,.31,.001,.68);noise(.018,.23,760,114,.48,.002,.76)
   for(let i=0;i<4;i++)noise(.037+i*.057,.098,3760-i*170,1140,.136-i*.022,.001,1.15)
   break
 case 'tech':
      case 'land':
        if(e.tech){swish(.23,.15);noise(.004,.115,1260,287,.16);body(.022,.11,279,120,.19);break}
        body(.001,heavy ? .253:.106,heavy?139:208,heavy?54:92,heavy ? .57:.205)
        noise(0,heavy ? .239:.121,heavy?416:681,126,heavy ? .55:.234,.001,.85)
        noise(.004,.088,1950,440,heavy ? .172:.096)
        noise(heavy ? .042:.027,.122,1170,230,heavy ? .229:.096,.003,.83)
        break
      case 'super':
        // A low draw of compressed air blooms into the first strike.
        noise(0,.19,1580,422,.29,.001,.89)
        body(.002,.286,191,45,.53)
        noise(.013,.37,112,swift?1530:891,.226,.155,.53)
        noise(.022,.312,swift?439:291,142,.31,.067,.8)
        swish(swift ? .238:.179,.252,.086)
        if(id===0){body(.061,.15,245,80,.24);noise(.09,.23,376,2394,.196,.089,.51);grit(.23,.112,5)}
        if(id===1){swish(.22,.174,.03);swish(.24,.142,.185);noise(.093,.14,4811,2243,.102,.019,.25)}
        if(id===2){grit(.056,.285,8);body(.11,.31,124,36,.59);noise(.21,.19,441,151,.17)}
        if(id===3){for(let i=0;i<3;i++){body(.031+i*.079,.12,260,64,.265);noise(.044+i*.079,.041,2731,440,.121)}}
        if(id===4){for(let i=0;i<6;i++)noise(.025+i*.059,.074,3300,6320,.134,.002,.105);grit(.145,.095,5)}
        if(id===5){swish(.259,.12,.052);swish(.31,.14,.236)}
        if(id===8){grit(.092,.14,6);body(.142,.287,178,46,.46)}
        if(id===9)for(let i=0;i<6;i++)noise(.038+.051*i,.122,4130-210*i,2080,.115,.019,.103)
        if(id===10)for(let i=0;i<10;i++){let t=.015+i*.032;noise(t,.023,4200,2000,.205,.0007,.48);noise(t+.003,.039,1530,711,.125)}
        if(id===11){swish(.34,.161,.03);swish(.33,.149,.163);noise(.139,.289,373,164,.32,.013,.74)}
        if(id===12){noise(.041,.385,258,2620,.31,.041,.76);body(.092,.27,248,51,.31)}
        if(id===13)for(let i=0;i<3;i++)noise(.021+i*.116,.113,1266,4719,.251,.005,.119)
        if(id===14){grit(.033,.191,8);body(.061,.299,198,42,.42)}
        if(id===15){swish(.31,.15,.024);swish(.288,.149,.169);noise(.029,.39,3210,2245,.161,.01,.051)}
        if(id===7)arc(.081,.156,12)
        if(id===6)grit(.077,.164,8)
        break
      case 'block':
        if(e.armor){
          body(.001,.208,309,83,.49)
          noise(.002,.086,1337,409,.42,.0006,.32)
          noise(.004,.123,3180,870,.17,.0004,.53)
          grit(.029,.142,5)
          break
        }
        if(e.perfect){
          // A bright, short deflection, with a broad upper band and no ringing tail.
          noise(.001,.078,3340,1820,.279,.001,.54);body(.001,.148,335,104,.448)
          for(let h=0;h<3;h++){const v=1420+h*585;noise(.004+h*.005,.192,v,v*.78,.084,.002,.115)}
          noise(.037,.16,2580,670,.146,.004,.34);body(.023,.107,474,131,.133);break
        }
        // Cloth against the forearm. The chest takes the second, lower pulse
        // when bracing against a heel or a committed strike.
        if(e.crouchBlock){
          body(.001,heavy?.145:.105,222,83,heavy?.407:.286)
          noise(.001,.059,1420,635,.376,.00068,.65)
          noise(.009,.087,693,219,.22,.002,.64)
          grit(.031,.061,3)
        }else{
          body(.001,heavy?.116:.078,335,125,heavy?.328:.244)
          noise(0,.043,2370,1060,.383,.0005,.73)
          noise(.005,.081,836,540,.352,.002,.59)
          noise(.015,.083,1630,820,.113,.00095,.49)
        }
        if(kick)noise(.004,.067,1190,312,.189,.003,.53)
        if(heavy){
          body(.014,.159,kick?163:213,68,kick?.287:.253)
          noise(.011,.136,601,161,.258,.0014,.72)
          noise(.023,.081,1760,641,.152,.001,.68)
        }
        break
      case 'hit':{
        const hit=(e.counter?1.13:1)*(fast ? .76:heavy?1.13:stroke===1?.91:.79)
        const weight=end?1.83:fast ? .68:heavy?1.29:stroke===0?.83:1
        const p=kick ? .79:1.04
        // A compact midrange click survives a phone speaker. Give the heel
        // more delay and the open palm a secondary slap, never a long tone.
        noise(.0002,kick ? .035:.023,kick?1820:3160,1040,.193*hit,.0004,.66)
        if(stroke===0)noise(.002,.031,1520,495,.177,.00052,.48)
        if(stroke===1){body(.009,.102,318,102,.185);noise(.008,.066,1090,301,.155)}
        if(stroke===2){body(.006,.159,174,57,.233);noise(.015,.103,861,203,.224,.0018,.69)}
        if(stroke===3){body(.008,.13,183,72,.216);noise(.009,.076,662,216,.222)}
        if(stroke===4){body(.009,.182,166,54,.262);noise(.008,.115,1260,312,.247,.0013,.64);swish(.136,.104,.014)}
        body(kick ? .011:.003,fast ? .054:.082,stone?380:460,145,.156*hit)
        if(e.punish){body(.006,.173,174,54,.27);noise(.015,.069,2800,612,.185,.005,.41)}
        if(e.branch==='reprise'&&e.last){body(.017,.22,127,41,.28);noise(.014,.105,2590,187,.16,.011,.36)}
        if(id===6&&!special)noise(.011,.046,2840,921,.27,.00066,.57)
        if(e.ignite){noise(.014,.191,1130,220,.39,.021,.54);grit(.038,.084,5)}
        if(stroke<0&&(e.move==='hook'||e.move==='palm'||e.move==='turbo'&&e.last)){body(.004,.21,189,58,.47);noise(.001,.075,3128,183,.27,.003,.72)}
        if(e.move==='sweep'||e.move==='whirl'||e.move==='skyDance'||e.move==='follow')swish(.205,.119,.013)
        if(e.repel){
          if(id===13||id===4){ // blade and ice
            for(let j=0;j<4;j++)noise(.004+.009*j,.076,4320-j*382,1560,.142,.00052,.25);
          }else if(id===10||id===15||id===5){ // card edge and fabric
            swish(.32,.122,.006);noise(.019,.067,3160,550,.224,.0008,.42)
          }else if(id===2||id===6||id===8||id===12||id===14){
            body(.009,.238,163,43,.418);noise(.035,.127,527,116,.26,.0019,.46);grit(.024,.061,4)
          }else if(kick){
            swish(.23,.093,.002);body(.016,.157,217,58,.247)
          }else{
            noise(.008,.048,2340,860,.264,.00061,.52);body(.012,.085,296,90,.194)
          }
          // A short double snap signals an open follow-up before the next input.
          if(e.opened){noise(.028,.04,4470,2580,.214,.00026,.33);noise(.061,.063,3450,1820,.215,.00027,.34)}
        }
        if(e.riposte){body(.004,.197,395,68,.41);noise(.003,.083,3950,1640,.32)}
        body(.001,.136*weight,245*p,heavy?63:82,hit*.54)
        noise(0,.046,2630*p,1700,.53*hit,.00042,.85)
        noise(.002,.077*weight,1150*p,440,.37*hit,.00091,.75)
        noise(.006,.117*weight,451*p,157,.49*hit,.002,.87)
        noise(.013,.064,3070*p,990,.143*hit,.00074,.79)
        // Slightly staggered contact of the knuckles or the boot heel.
        noise(kick ? .021:.009,.033,1750,865,.29*hit,.00071,.69)
        if(heavy||end){
          body(.018,end ? .413:.243,123,end?39:51,end ? .59:.37)
          noise(.022,end ? .44:.26,253,91,end ? .61:.32,.003,.7)
          noise(.036,.112,1540,381,.21,.001,.75)
        }
        if(special){
          if(id===2){
            body(.012,end ? .4:.22,114,42,.51);noise(.042,.29,396,121,.37,.005,.6)
          }else if(id===3){
            body(.004,.119,366,78,.29);noise(.012,.19,1880,180,.135,.026,.32);body(.064,.11,191,68,.26)
          }else if(id===4){
            for(let i=0;i<5;i++)noise(.002+i*.017,.087,3350+280*i,1770,.091,.0006,.27)
          }else if(id===5){
            noise(.003,.131,3310,270,.31,.01,.38);noise(.022,.096,1140,2820,.14,.01,.42)
          }else if(id===6){
            body(.009,end ? .429:fast ? .139:.259,173,51,fast ? .26:.52)
            noise(.016,fast ? .119:.237,719,189,fast ? .23:.31,.003,.65)
            grit(.023,fast ? .105:.207,end?10:fast?3:6)
          }else if(id===7){
            noise(.003,fast ? .109:.214,1120,3340,.167,.014,.53)
            arc(.01,fast ? .133:.201,end?13:fast?4:7)
            if(end)noise(.084,.322,2720,441,.194,.019,.51)
          }else if(id===8){
            body(.012,fast?.142:.235,168,56,.49);noise(.032,.121,812,238,.27,.001,.71)
          }else if(id===9){
            noise(.005,.112,4380,2780,.125,.001,.137);noise(.015,.146,2554,769,.091,.01,.275)
          }else if(id===10){
            if(move==='cash'){grit(.013,.155,7);body(.031,.229,211,51,.46)}
            else {noise(.001,.048,3770,1350,.32,.00065,.52);noise(.026,.111,2055,925,.165,.006,.57)}
          }else if(id===11){
            swish(.21,.121,.012);body(.024,.172,222,61,.285)
          }else if(id===12){
            noise(.002,fast?.135:.233,1963,270,.27,.001,.92);noise(.02,end?.395:.141,3921,885,.159,.011,.7)
          }else if(id===13){
            noise(.001,.062,4269,1243,.238,.0006,.391);noise(.004,end?.24:.107,2820,2290,.133,.001,.116)
          }else if(id===14){
            body(.02,fast?.122:.29,157,46,.46);if(!fast)grit(.032,.207,10)
          }else if(id===15){
            swish(.26,.122,.014);noise(.001,.066,1140,522,.256,.001,.281);noise(.013,.109,2326,1878,.108,.004,.104)
          }else if(id)noise(.012,end ? .39:.136,2790,387,end ? .284:.13,.024,.42)
          else noise(.011,end ? .336:.142,571,170,end ? .53:.27,.01,.51)
        }
        if(end){
          noise(.069,.326,1220,119,.264,.034,.72)
          noise(.117,.28,3411,502,.101,.009,.56)
          body(.044,.42,138,37,.44)
          for(let q=0;q<6;q++)noise(.061+.025*q,.083,1116+300*q,182,.119-.014*q,.001,.82)
        }
        break
      }
      case 'ko':
        // Leave room for the contact transient before the low room decay.
        body(.074,.463,123,38,.57)
        noise(.055,.601,282,76,.46,.023,.54)
        noise(.078,.531,1363,174,.169,.015,.85)
        noise(.151,.41,833,123,.111,.029,.77)
        break
    }
    // Subtle early room reflections and a DC blocker. Bound individual peaks
    // before feeding the limiter so rapid attack chains keep their dynamics.
    let low=0
    const a=~~(.0325*rate),b=~~(.0517*rate),cut=turn*32/rate
    const gain=type==='hit'?(end?1.21:heavy?1.09:fast ? .86:.96):type==='block' ? .98:1
    for(let i=0;i<length;i++){
      let v=out[i]
      if(i>=a)v+=out[i-a]*.104
      if(i>=b)v+=out[i-b]*.073
      low+=cut*(v-low)
      v=(v-low)*gain
      out[i]=v/Math.sqrt(1+v*v)*min(1,(length-1-i)/(.01*rate))
    }
    return out
  }
  // Keep immutable mono buffers, never source nodes. The sound identity excludes
  // world coordinates, animation indices, damage and other non-audible metadata.
  const bank=new Map()
  const capacity=152,ready=new Set()
  let warmTimer=null,rate=0
  function stopWarm(){
    if(warmTimer!==null)clearTimeout(warmTimer)
    warmTimer=null
  }
  // Run one synthesis per timer while the selected fighters' images load.
  // Anything still missing at the start of play uses the normal cold path.
  function prewarm(ids,Duel){
    stopWarm()
    ready.clear()
    if(!on||!ac||!bus||ac.state==='closed')return
    const queue=[]
    function plan(id,e){
      const v=describe(e,id)
      if(!bank.has(v.key)&&!ready.has(v.key))queue.push(v)
      ready.add(v.key)
    }
    for(const slot of ['inside',0,3,'skill',1,2,4])for(const id of ids){
      const special=slot==='skill'
      if(special&&!Duel.starterCodes)continue
      const m=special?Duel.starters[id]:Duel.normals[id][slot]
      const move=special?Duel.starterCodes[id]:m?m.code:'inside'+id
      const strikes=m?m.strikes:[{}]
      const action={move,stroke:m?.stroke,special}
      plan(id,{...action,type:'whiff',heavy:special||strikes[0].heavy})
      strikes.forEach(({heavy},i)=>plan(id,{...action,type:'hit',heavy,count:strikes.length,last:i===strikes.length-1}))
      if(slot===0||slot===3)plan(id,{...action,type:'block',heavy:strikes[0].heavy})
    }
    function next(){
      warmTimer=null
      if(!on||!ac||ac.state==='closed')return
      const v=queue.shift()
      try{
        if(!bank.has(v.key))remember(v.key,render(v,rate))
      }catch{return}
      if(queue.length)warmTimer=setTimeout(next,1)
    }
    if(queue.length)warmTimer=setTimeout(next,1)
  }
  function remember(key,samples){
    if(bank.has(key))return bank.get(key)
    const buffer=ac.createBuffer(1,samples.length,rate)
    buffer.getChannelData(0).set(samples)
    // An uncommon variant may displace another one, never the pair's warm set.
    if(bank.size>=capacity)for(const k of bank.keys())if(!ready.has(k)){bank.delete(k);break}
    bank.set(key,buffer)
    return buffer
  }
  function variant(e,kick,fast,end,stroke){
    switch(e.type){
      case 'hit':{
        const m=e.move
        const accent=stroke>=0?0:m==='hook'||m==='palm'||m==='turbo'&&e.last?1:
          m==='sweep'||m==='whirl'||m==='skyDance'||m==='follow'?2:m==='cash'?3:0
        return +!!e.heavy|kick<<1|!!e.special<<2|!!fast<<3|!!end<<4|
          !!e.counter<<5|!!e.punish<<6|!!e.riposte<<7|!!e.ignite<<8|
          !!(e.branch==='reprise'&&e.last)<<9|accent<<10|(stroke+1)<<12|!!e.repel<<16|!!e.opened<<17
      }
      case 'whiff':return +!!e.heavy|kick<<1|!!e.special<<2|(stroke+1)<<3
      case 'ritual':return +!!e.win
      case 'dash':return +!!e.slip|!!e.cancel<<1
      case 'exchange':return +!!e.heavy|!!e.air<<1
      case 'block':return e.armor?1:e.perfect?2:(e.crouchBlock?3:0)|!!e.heavy<<2|kick<<3
      case 'land':case 'tech':return +!!e.heavy|!!e.tech<<1
      case 'foot':return +!!e.heavy|!!e.walk<<1
      case 'stopStep':return +!!e.heavy
      default:return 0
    }
  }
  function event(e,id=0){
    if(!on||!bus||!ac||ac.state==='closed'||ac.state==='interrupted'||!e||live.size>=18)return
    const v=describe(e,id)
    if(!v)return
    // A cold event can occur if a fight is started before prewarm. Keep the
    // original sound and its immediate onset; warm playback does no DSP.
    const sound=bank.get(v.key)||remember(v.key,render(v,rate))
    const source=ac.createBufferSource()
    source.buffer=sound
    if(source.playbackRate){
      const weight=e.type==='hit'?(e.last&&e.special?-.095:e.heavy?-.055:.033):e.type==='land'&&e.heavy?-.065:0
      source.playbackRate.value=.966+weight+random()*.068
    }
    const pan=null
    if(pan){
      pan.pan.value=max(-.34,min(.34,((e.x??640)-640)/1230))
      source.connect(pan);pan.connect(bus)
    }else source.connect(bus)
    source.onended=()=>{live.delete(source);source.disconnect();if(pan)pan.disconnect()}
    live.add(source)
    source.start()
  }

  function play(e,id){try{event(e,id)}catch(_){}}
  function close(){stopWarm();try{on=false;bank.clear();ready.clear();if(ac)ac.close()}catch(_){} ac=null;bus=null;volume=null;live.clear();on=true}
  return {unlock,prewarm,stopWarm,play,close,enable(v){try{enable(v)}catch(_){}}}
})();module.exports=sfx;
