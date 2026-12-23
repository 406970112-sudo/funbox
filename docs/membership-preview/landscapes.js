'use strict';

// Purely decorative. A shared drawing is reused for every instance of a motif.
function panorama(theme,place='swatch'){
  return `<span class="panorama" aria-hidden="true"><canvas data-sky="${theme}" data-place="${place}"></canvas></span>`;
}

const paintDetails=(()=>{
  const cache=new Map();
  const sizes={home:[345,87],search:[375,103],profile:[345,98],compact:[345,98],trim:[375,82],
    studio:[350,210],plan:[170,163],swatch:[160,96],toy:[100,100]};
  const shades={
    orbit:['#9399fa','#665ee0','#d3d2fb'],orange:['#ffaa44','#ed7022','#ffd69a'],
    sea:['#47bdff','#2288df','#95dcfa'],peach:['#ff91ac','#ed5383','#fcc2de']
  };
  function draw(key,place){
    const canvas=document.createElement('canvas');
    const [w,h]=sizes[place];
    canvas.width=w*3;canvas.height=h*3;
    const g=canvas.getContext('2d');
    g.scale(3,3);
    g.lineCap='round';g.lineJoin='round';
    const [,,haze]=shades[key]||shades.orbit;
    const group=(x,y,scale,angle,fn)=>{
      g.save();g.translate(x,y);g.rotate(angle);g.scale(scale,scale);fn();g.restore();
    };
    const fill=(shape,color)=>{g.fillStyle=color;g.fill(shape)};
    const stops=(gradient,colors)=>{
      colors.forEach((c,i)=>gradient.addColorStop(i/(colors.length-1),c));
      return gradient;
    };
    const linear=(x,y,u,v,...colors)=>stops(g.createLinearGradient(x,y,u,v),colors);
    const glow=(x,y,r,...colors)=>stops(g.createRadialGradient(x,y,0,x,y,r),colors);
    const path=(d,color)=>fill(new Path2D(d),color);
    function oval(x,y,a,b,color,angle=0) {
      const shape=new Path2D();
      shape.ellipse(x,y,a,b,angle,0,Math.PI*2);
      fill(shape,color);
    }
    function stroke(d,color,width,dash=[]){
      g.strokeStyle=color;g.lineWidth=width;g.setLineDash(dash);
      g.stroke(typeof d==='string'?new Path2D(d):d);
      g.setLineDash([]);
    }
    function shadow(x,y,a,b,color='#42519843'){
      g.save();g.translate(x,y);g.scale(a,b);
      oval(0,0,1,1,glow(0,0,1,color,'#49509913','#49509900'));
      g.restore();
    }
    function star(x,y,r,angle=.16) {
      group(x,y,r/10,angle,()=>{
        const points=Array.from({length:10},(_,i)=>{
          const radius=i%2?6.3:12, a=i*Math.PI/5;
          return [radius*Math.sin(a),-radius*Math.cos(a)];
        });
        const mix=([x,y],[u,v],t)=>[x+(u-x)*t,y+(v-y)*t];
        const p=new Path2D();
        p.moveTo(...mix(points[0],points[9],.4));
        points.forEach((point,i)=>{
          const t=i%2?.16:.4;
          p.lineTo(...mix(point,points[(i+9)%10],t));
          p.quadraticCurveTo(...point,...mix(point,points[(i+1)%10],t));
        });
        p.closePath();
        g.translate(0,1);fill(p,'#ed9125');g.translate(0,-1);
        fill(p,glow(-4,-6,17,'#ffffcb','#ffe67b','#ffc541','#ff9f28'));
        stroke(p,linear(0,-8,1,9,'#fffde9','#fff6b650','#ffab2100'),.9);
        oval(-5,-3,1.9,.85,'#fffbd8aa',-.22);
      });
    }
    function cloud(x,y,scale){
      group(x,y,scale,0,()=>{
        shadow(1,5,38,10,'#5459a81a');
        // Dip the underside into the sky and light the tops individually.
        function puff(x,y,r){
          oval(x,y,r,r*.93,glow(x-.21*r,y-.94*r,1.92*r,'#fff','#fafaff',haze+'aa',haze+'00'));
        }
        puff(5,-6,15);puff(21,-6,12);puff(-26,-3,10);puff(-8,-10,19);
      });
    }
    function planet(x,y,scale=1){
      group(x,y,scale,-.33,()=>{
        function orbit(front) {
          const loop=new Path2D();
          loop.ellipse(0,0,32,10,0,front?0:Math.PI,front?Math.PI:2*Math.PI);
          const sun=linear(-32,0,32,0,'#ffbd48','#ffe890','#ffd467','#fff19a','#ffb139');
          g.translate(0,1.6);
          stroke(loop,'#eba543',7.4);
          g.translate(0,-1.6);
          stroke(loop,sun,7.8);
          g.translate(0,-1.6);
          stroke(loop,linear(-32,0,32,0,'#fff5c470','#fffde3','#ffea99','#fff5ab','#ffdc69'),3.1);
          g.translate(0,1.6);
        }
        shadow(1,4,39,25,'#3b36ad69');
        orbit(false);
        oval(0,0,23,23,glow(-10,-15,39,'#e6ebff','#acbbff','#8a90ff','#665cda','#9384fa'));
        for(const [u,v,r] of [[-10,-5,4],[6,-13,3.6],[13,-3,2.1],[-3,17,2.4],[5,15,1.5]]){
          oval(u,v+.8,r,r,'#edeaff77');
          oval(u,v,r,r,glow(u,v+r*.8,r*2,'#9499fa','#7777eb','#514fb8'));
        }
        g.save();
        g.beginPath();g.arc(0,0,23,0,2*Math.PI);g.clip();
        stroke('M-24 10 Q0 18 24 10',linear(0,6,0,19,'#3a298fce','#43207500'),9);
        g.restore();
        orbit(true);
      });
    }
    function rocket(x,y,scale=1) {
      group(x,y,scale,-.79,()=>{
        const metal=linear(-19,0,19,0,'#9298d7','#d5dbff','#fff','#f6f7ff','#a8b3f8');
        const blue=linear(-17,0,17,0,'#474dc8','#7780fa','#afbaff','#768bff','#404cd2');
        path('M0 46 C-5 46 -16 15 0 15 C16 15 5 46 0 46',glow(0,24,22,'#fff6aa','#ffcf56','#ff791e'));
        path('M-3 39 Q-13 22 -2 22 Q2 28 -3 39','#fff9c790');
        for(const side of [1,-1]){
          g.save();g.scale(side,1);
          path('M13 -5 C25 -3 34 16 31 21 Q29 25 21 19 L12 16Z',glow(25,3,19,'#96abff','#6f79f7','#3743bf'));
          g.restore();
        }
        path('M-10 11 L-12 20 Q-14 25 -9 26 L9 26 Q14 25 12 20 L10 11Z',blue);
        shadow(0,-6,26,42,'#363a956e');
        path('M0 -42 C14 -42 30 -11 17 14 Q15 20 8 20 L-8 20 Q-15 20 -17 14 C-30 -11 -14 -42 0 -42',metal);
        path('M-17 -24 Q-8 -44 0 -42 Q8 -43 17 -24 Q0 -19 -17 -24',blue);
        oval(1,-3,11.8,12,'#545a9933');
        oval(0,-5,11.4,11.4,linear(-9,-14,8,4,'#c3ceff','#6874e6','#303da9'));
        oval(0,-5,9.3,9.3,'#646de4');
        star(0,-5,8,.35);
      });
    }
    function leaf(x,y,scale,rot){
      group(x,y,scale,rot,()=>{
        path('M0 0 C0 -15 18 -19 23 -16 C24 -5 9 3 0 0',linear(5,-16,12,0,'#e7ffac','#95d749','#37974c'));
        stroke('M1 -1 Q7 -8 17 -11','#d8f990a0',1.4);
      });
    }
    function fruit(x,y,scale){
      group(x,y,scale,-.16,()=>{
        if(key==='peach'){
          const peach='M0 -17 C-20 -31 -39 -6 -23 11 C-14 22 -2 22 0 26 C4 20 26 22 28 -2 C30 -18 14 -26 0 -17';
          path(peach,glow(-10,-14,44,'#fffcd1','#ffcdaf','#ff87a0','#eb4c78'));
          path('M0 -17 Q-9 -7 3 10 Q-5 -6 4 -18',linear(0,-19,2,9,'#de5868','#ff95a000'));
          leaf(-2,-17,.88,-.04);
        }else{
          oval(0,2,25,24,glow(-11,-14,44,'#fff59d','#ffc635','#ff9019','#ed5b11'));
          for(const [u,v] of [[9,13],[15,9],[16,14],[5,16],[10,18]]){
            oval(u,v,.9,.9,'#b94d155c');
          }
          leaf(-2,-19,.9,.31);
          stroke('M-2 -19 Q-1 -22 -6 -27','#678331',3);
        }
        oval(-15,-10,5,2.8,'#fffff5af',-.79);
        oval(-20,-3,1.6,1.6,'#fff7d899');
      });
    }
    function whale(x,y,scale){
      group(x,y,scale,-.12,()=>{
        path('M14 4 Q28 9 27 -8 Q17 -13 21 -23 Q28 -23 32 -16 Q38 -23 44 -21 Q44 -11 34 -8 Q32 14 12 16',glow(31,-22,35,'#c4f8ff','#62caff','#3287ed','#305ad0'));
        path('M-29 2 C-29 -26 12 -29 18 -5 Q20 5 26 5 C18 29 -29 27 -29 2',glow(-15,-14,36,'#b9faff','#5fc8ff','#388eee','#3766d7'));
        path('M-29 1 Q-9 9 2 10 Q12 13 21 11 C6 28 -29 23 -29 1',linear(0,3,0,21,'#fff','#c3eaff'));
        oval(-13,-3,2,2.7,'#16345b');oval(-13.4,-4.2,.65,.65,'#fff');
        oval(-7,1,3,1.6,'#ffb3aa');
        oval(10,8,8,4,linear(9,4,10,13,'#85ddff','#3076e5'),.6);
        stroke('M-27 2 Q-23 5 -19 2','#2a5276',1.1);
        for(const [u,v,a] of [[-6,-27,-.56],[1,-24,.7]]){
          oval(u,v,2.6,4.8,linear(u-2,v-3,u+2,v+3,'#e6feff','#53c5fb'),a);
        }
      });
    }
    function soda(x,y,scale) {
      group(x,y,scale,.13,()=>{
        const glass=linear(-23,0,23,0,'#ffc570','#ffe89c','#ffae2d','#ff8626');
        path('M-23 -20 L22 -20 L17 29 Q14 37 -1 37 Q-16 37 -18 30Z',glass);
        path('M-20 1 Q-7 8 21 -4 L17 29 Q13 37 -1 37 Q-17 37 -18 30Z',linear(-15,-2,9,35,'#fff2a3','#ffc22e','#f26b24'));
        oval(0,-19,23,6,'#fff9df');
        oval(0,-19,20,4,'#ec9630');
        stroke('M6 -19 L10 -36 Q10 -38 14 -39 L25 -43','#178eab',5);
        stroke('M5 -20 L9 -37 L24 -44','#9ce9fe',1.7);
        stroke('M-14 -9 L-11 24','#fff9',3.4);
        bubble(7,18,4);bubble(-1,9,2);bubble(10,-8,2.7);
        group(-18,-17,.89,0,()=>{
          oval(0,0,19,19,linear(-8,-18,0,20,'#ffc135','#ef7813'));
          oval(0,-1,16,16,'#fff8d8');
          for(let i=0;i<8;i++){
            g.rotate(Math.PI/4);
            path('M0 -1 L-4 -11 Q-5 -15 0 -15 Q5 -15 4 -11Z',linear(0,-15,0,-2,'#ff9824','#ffdc41'));
          }
        });
        leaf(-20,-34,.66,.6);
      });
    }
    function sail(x,y,scale) {
      group(x,y,scale,-.09,()=>{
        stroke('M0 -36 L0 18','#3768bd',4.8);
        path('M0 -36 Q-10 -40 -19 -34 L-14 -30 L-19 -25 Q-12 -30 0 -26Z',linear(0,-38,-5,-26,'#ff9163','#ff4b26'));
        path('M-4 -27 Q-25 -9 -31 8 Q-14 3 -4 8Z',linear(-30,0,-2,2,'#b7d2ff','#fff','#d4e7ff'));
        path('M3 -25 Q25 -6 28 10 L3 7Z',linear(0,0,27,0,'#ffb62c','#ffec87','#ffa01d'));
        path('M-36 14 Q-2 10 35 15 Q27 33 15 33 L-16 33 Q-31 32 -36 14',linear(-14,13,9,37,'#6ee2fd','#3b9eff','#2656d7'));
        stroke('M-35 14 Q-2 10 35 15','#fff',4);
        for(const x of [-13,0,13])oval(x,22,3,3,'#f1fbff');
        stroke('M-35 31 Q-26 24 -18 31 T0 31 T18 31 T36 31','#ffffffdb',3.5);
      });
    }
    function balloon(x,y,scale) {
      group(x,y,scale,.15,()=>{
        for(const side of [-1,1])stroke(`M${side*12} 11 L${side*7} 31`,'#b8654b',2);
        path('M-10 26 L10 26 Q11 42 3 42 L-3 42 Q-11 42 -10 26',linear(-8,26,7,40,'#ffe393','#ff9724','#cb5a17'));
        stroke('M-9 27 L9 27','#ffc244',4);
        path('M-9 20 C-44 -7 -28 -39 0 -39 C28 -39 44 -7 9 20Z',glow(-14,-30,58,'#ffede2','#ff8ea0','#e94179'));
        path('M-6 20 C-29 -9 -15 -39 0 -39 C15 -39 29 -9 6 20Z',linear(-15,-39,11,14,'#fff3d7','#ffcfaf','#ff8c99'));
        stroke('M-9 19 L9 19','#ff8097',4);
        oval(-17,-26,5,2.6,'#fff9',-.86);star(0,-9,10);
      });
    }
    function pass(){
      group(50,50,.95,-.12,()=>{
        const p=new Path2D();p.roundRect(-40,-29,80,58,12);
        g.translate(0,4);fill(p,'#5650c9');g.translate(0,-4);
        fill(p,linear(-26,-32,15,31,'#c0ceff','#8188fa','#5556e1'));
        stroke(p,linear(-28,-31,15,9,'#fff','#eef0ff24'),2);
        star(0,0,23,.18);
      });
    }
    const motif=key==='orbit'?planet:key==='sea'?whale:fruit;
    const discovery={orbit:rocket,orange:soda,sea:sail,peach:balloon}[key];
    function bubble(x,y,r){
      oval(x,y,r,r,glow(x-r*.43,y-r*.5,1.5*r,'#fff','#ffffff28','#ffffff60','#fff'));
      oval(x-r*.4,y-r*.4,r*.19,r*.19,'#fff');
    }
    function accent(x,y,k){
      if(key==='sea'||key==='orange')bubble(x,y,k);
      else star(x,y,k);
    }
    function background(){
      const [, ,top,,,,,,,tint]=skins[key];
      g.fillStyle=linear(0,0,0,h,place==='plan'?tint:top,'#ffffff');
      g.fillRect(0,0,w,h);
    }
    function rainbow(x,y,k){
      group(x,y,k,0,()=>{
        ['#ff92a496','#ffc265aa','#ffffcdb5','#6ecce693'].forEach((c,i)=>{
          const p=new Path2D();p.arc(0,0,42-5*i,Math.PI*.96,2*Math.PI);
          stroke(p,c,5.2);
        });
      });
    }
    switch(place) {
      case 'toy':
        if(key==='pass')pass();
        else if(key==='star')star(50,50,43);
        else motif(key==='sea'?42:50,51,key==='orbit'?1.38:key==='sea'?1.25:1.54);
        break;
      case 'trim':
        stroke('M12 71 Q119 -4 253 39',linear(16,0,250,0,'#fff3','#fff','#fffa','#fff0'),1.1);
        if(key==='peach')rainbow(34,65,.85);
        cloud(30,66,.99);cloud(262,44,.48);accent(110,30,7);
        if(key==='sea'||key==='orange')bubble(122,23,3.8);
        break;
      case 'home':
        stroke('M100 76 Q142 -13 216 44 T303 30','#ffffffed',1.25);
        cloud(221,20,.44);cloud(131,51,.45);
        shadow(202,63,22,5,'#3e479f30');
        motif(key==='sea'?184:190,key==='orbit'?36:37,key==='orbit'?.89:key==='sea'?.82:.84);
        accent(139,24,6.7);accent(229,54,5.7);
        break;
      case 'search':
        if(key==='peach')rainbow(319,79,1.15);
        else stroke('M327 57 C388 -11 383 114 321 53','#fff',1.4,[4,4]);
        cloud(283,90,1.1);cloud(357,83,1.23);cloud(322,96,1.06);
        shadow(316,76,33,8);
        discovery(310,43,.92);
        accent(259,23,6.4);accent(356,54,4.6);
        break;
      case 'compact':
      case 'profile':
        stroke('M175 54 Q212 -14 310 18','#ffffffb8',1.3);
        cloud(236,96,1.35);cloud(294,100,.87);
        shadow(237,57,33,7);
        if(place==='compact'){
          motif(263,20,.62);accent(312,15,5.8);
        }else{
          motif(236,key==='orbit'?30:33,key==='peach'?.82:.89);accent(288,15,6);
        }
        break;
      case 'swatch':
      case 'studio':
      case 'plan':{
        background();
        const studio=place==='studio', plan=place==='plan';
        const x=studio?287:plan?102:106, y=studio?69:plan?111:53;
        if(key==='peach')rainbow(x-30,y+25,1.4);
        stroke(`M0 ${h*.85} Q${w*.63} ${h*.15} ${w} ${y}`,'#ffffffc0',1.6);
        cloud(x-46,y+39,1.19);cloud(x+42,y+25,1.23);
        if(studio){
          cloud(28,140,1.87);
          discovery(56,118,1.04);
          accent(74,53,9);accent(238,150,10);
        }
        shadow(x,y+32,43,7);motif(x,y,studio?1.19:plan?1.15:1.05);
        accent(x-46,y-8,7);accent(x+35,y-27,5);
        cloud(x+18,h+9,1.1);cloud(3,h+6,1.5);
        break;
      }
    }
    return canvas;
  }
  return root=>{
    for(const el of root.querySelectorAll('canvas[data-sky],canvas[data-toy],canvas[data-trim]')){
      const {sky,toy,trim,place}=el.dataset;
      const id=sky||toy||trim, scene=place||(trim?'trim':'toy');
      const key=id+'/'+scene;
      if(!cache.has(key))cache.set(key,draw(id,scene));
      const source=cache.get(key);
      el.width=source.width;el.height=source.height;
      el.getContext('2d').drawImage(source,0,0);
    }
  };
})();
