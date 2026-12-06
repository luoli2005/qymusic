import type { TerrainSettings } from "../../shared/terrain";
import { TerrainHistory, terrainHistorySeconds, terrainProfile } from "../player/terrainHistory";

const pigments = {
  aurora: [[10,31,43],[22,78,94],[29,145,143],[127,199,155],[246,222,156],[255,246,215]],
  ember: [[34,26,47],[80,46,83],[151,65,91],[215,108,80],[253,182,112],[255,234,180]],
  glacier: [[18,31,52],[40,76,126],[62,123,169],[107,184,213],[175,221,226],[240,247,245]],
};
type Point = {x:number;y:number;level:number};

function interpolate(palette: number[][], value: number, light: number) {
  const t = Math.min(.999, Math.max(0,value)) * (palette.length - 1);
  const a = Math.floor(t), f = t - a;
  return 'rgb(' + palette[a].map((c,i) => Math.min(255,Math.round((c*(1-f)+palette[a+1][i]*f)*light))).join(' ') + ')';
}
const inkTables = Object.fromEntries(Object.entries(pigments).map(([name, p]) => [name,
  Array.from({length:48},(_,v)=>Array.from({length:12},(_,l)=>interpolate(p,v/47,.65+l*.052)))
])) as Record<TerrainSettings['terrainPalette'],string[][]>;

export function frequencyLabel(value:number) { return value >= 1000 ? (value/1000).toLocaleString("en-US",{maximumFractionDigits:2}) + "k" : String(Math.round(value)); }

export function terrainPoint(x:number, age:number, level:number, width:number, height:number):Point {
  const t=age/terrainHistorySeconds;
  const perspective=1/(1+.42*t);
  return {
    x:width*(.48+.15*t+(x-.5)*.86*perspective),
    y:height*(.86-.53*t-(x-.5)*.14*perspective-level*.51*perspective),
    level,
  };
}

export function createTerrainDrawing() {
  const profiles = new WeakMap<Uint8Array,Float32Array>();
  let range = "", last = "";
  return (ctx:CanvasRenderingContext2D, width:number, height:number, history:TerrainHistory, settings:TerrainSettings, density:number, intensity:number) => {
    const {terrainLowHz:low,terrainHighHz:high,terrainPalette:palette}=settings;
    const columns=28+Math.round(density*.58), rows=12+Math.round(density*.36);
    const nextRange = [low,high,columns].join('/');
    const next = [width,height,history.revision,nextRange,palette,rows,intensity,ctx.canvas.width,ctx.canvas.height].join('/');
    if (last===next) return;
    last=next;
    // A new mapping must also reproject the history recorded before the frequency controls changed.
    const invalidate=range!==nextRange;
    range=nextRange;
    ctx.clearRect(0,0,width,height);
    const point=(x:number,age:number,level=0)=>terrainPoint(x,age,level,width,height);
    const segment=(a:Point,b:Point)=>{ctx.moveTo(a.x,a.y);ctx.lineTo(b.x,b.y);};
    const gain=intensity/65, table=inkTables[palette];
    const floor=[point(0,0),point(1,0),point(1,terrainHistorySeconds),point(0,terrainHistorySeconds)];
    ctx.beginPath();ctx.moveTo(floor[0].x,floor[0].y);for(const q of floor.slice(1))ctx.lineTo(q.x,q.y);ctx.closePath();
    ctx.fillStyle=table[0][3];ctx.fill();ctx.lineWidth=1;ctx.strokeStyle=table[12][5];ctx.stroke();
    ctx.beginPath();
    for(let i=1;i<16;i++) segment(point(i/16,0),point(i/16,terrainHistorySeconds));
    for(let i=1;i<12;i++) segment(point(0,terrainHistorySeconds*i/12),point(1,terrainHistorySeconds*i/12));
    ctx.lineWidth=.7;ctx.strokeStyle=table[9][3];ctx.stroke();

    const now=history.samples.at(-1)?.time??0;
    const surfaces:Point[][]=[];
    let lastAge=Infinity;
    for(const sample of history.samples){
      const age=now-sample.time;
      let profile=profiles.get(sample.spectrum);
      if(invalidate || !profile){
        profile=terrainProfile(sample.spectrum,sample.sampleRate,low,high,columns);profiles.set(sample.spectrum,profile);
      }
      if (lastAge-age < terrainHistorySeconds/rows && age>0) continue;
      lastAge=age;
      const levels=profile;
      surfaces.push(Array.from(levels, (level,i)=>point(i/(columns-1),age,Math.min(1.12,level**1.42*gain))));
    }
    for(let row=1;row<surfaces.length;row++){
      const back=surfaces[row-1],front=surfaces[row];
      for(let i=columns-2;i>=0;i--){
        const a=back[i],b=back[i+1],c=front[i+1],d=front[i];
        const elevation=(a.level+b.level+c.level+d.level)/4;
        const shade=Math.max(0,Math.min(11,Math.round(5+(d.level-c.level)*23+(a.level-d.level)*15)));
        const ink=table[Math.min(47,Math.round(elevation*47))][shade];
        ctx.beginPath();ctx.moveTo(a.x,a.y);ctx.lineTo(b.x,b.y);ctx.lineTo(c.x,c.y);ctx.lineTo(d.x,d.y);ctx.closePath();
        ctx.fillStyle=ink;ctx.fill();ctx.strokeStyle=ink;ctx.lineWidth=.65;ctx.stroke();
        ctx.beginPath();
        if(i%3===0)segment(a,d);
        segment(c,d);
        ctx.lineWidth=row%4===0?.85:.6;
        ctx.strokeStyle=row%4===0?"rgba(198,235,225,.48)":"rgba(153,220,215,.23)";
        ctx.stroke();
      }
    }
    const front=surfaces.at(-1);
    if(front){
      ctx.beginPath();ctx.moveTo(front[0].x,front[0].y);for(const q of front.slice(1))ctx.lineTo(q.x,q.y);
      const bottomRight=point(1,0),bottomLeft=point(0,0);
      ctx.lineTo(bottomRight.x,bottomRight.y);ctx.lineTo(bottomLeft.x,bottomLeft.y);ctx.closePath();
      const wash=ctx.createLinearGradient(0,height*.30,0,height*.97);wash.addColorStop(0,table[32][4]);wash.addColorStop(1,table[1][4]);
      ctx.fillStyle=wash;ctx.fill();
      ctx.save();ctx.clip();ctx.beginPath();
      for(let band=1;band<8;band++) segment(point(0,0,band/8),point(1,0,band/8));
      for(let i=0;i<columns;i+=4) segment(point(i/(columns-1),0),front[i]);
      ctx.lineWidth=.75;ctx.strokeStyle="rgba(203,231,212,.14)";ctx.stroke();ctx.restore();
      ctx.beginPath();ctx.moveTo(front[0].x,front[0].y);for(const q of front.slice(1))ctx.lineTo(q.x,q.y);
      ctx.strokeStyle=table[45][11];ctx.lineWidth=1.65;ctx.stroke();
    }
    ctx.font=Math.max(9,Math.min(12,width*.013))+'px ui-monospace, monospace';ctx.fillStyle='#b6c8cc';ctx.textBaseline='middle';
    for(const fraction of [0,.25,.5,.75,1]){
      const q=point(fraction,0);ctx.textAlign='center';ctx.fillText(frequencyLabel(low*(high/low)**fraction)+(fraction===1?' Hz':''),q.x,q.y+Math.max(8,height*.026));
    }
    const far=point(1,terrainHistorySeconds);ctx.textAlign='right';ctx.fillText('4.8 秒前',far.x+2,far.y-9);
  };
}
