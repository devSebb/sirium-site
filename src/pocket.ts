// Offline review for the three full casts. This entry is only built by tools/pocket.mjs.
import { createActor, studio } from './companions';
import { disposeCandidate, roster } from './gl/candidates/roster';
import { MOODS } from './gl/candidates/kit';

const at = (id: string) => document.getElementById(id)!;
const tabs = [...document.querySelectorAll<HTMLButtonElement>('nav button')];
const sheets = [...document.querySelectorAll<HTMLImageElement>('#sheets img')];
const poses = [...document.querySelectorAll<HTMLImageElement>('#poses img')];
const select = document.querySelector('select')!;
const canvas = document.querySelector('canvas')!;
const stage = at('stage');
const sequence = ['arriving', ...MOODS] as const;
const reduce = matchMedia('(prefers-reduced-motion: reduce)');
const pressed = (b: Element, on: boolean) => b.setAttribute('aria-pressed', String(on));
const shot = { yaw: 0, pitch: .113, night: 0, close: false, far: false };
let actor: Awaited<ReturnType<typeof createActor>> | undefined;
let engine: ReturnType<typeof studio> | undefined;
let batch = 0, index = 0, revision = 0;
let list = roster.filter(e => e.batch === 'Light shift');
let state = 1, phase = 0, touring = false, travelling = false;
let last = 0, raf = 0;
const states = sequence.map((_, i) => {
  const button = document.createElement('button');
  button.textContent = ['Arrive','Idle','Listen','Think','Speak','Needs you','Approve','Away'][i];
  button.onclick = () => pose(i, false);
  at('states').append(button);
  return button;
});

function pose(i: number, play: boolean) {
  state = i;
  phase = 0;
  touring = play && !reduce.matches;
  at('play').textContent = touring ? 'Stop' : 'Play all';
  states.forEach((b,j) => pressed(b,i===j));
  const key = sequence[i];
  actor?.moods.set(key === 'arriving' ? 'idle' : key);
  at('cue').textContent = list[index].states[key] ?? '';
  if (engine) draw();
  else void showFrame();
}

// WebGL can be disabled in embedded viewers. Keep the real, rendered state changes.
async function showFrame() {
  const img = state === 1 ? sheets[batch] : poses[batch];
  const id = revision, current = state;
  if (!img.complete) await img.decode();
  if (id !== revision || state !== current) return;
  const rest = state === 1;
  const width = rest ? 306 : 260, height = rest ? 428 : 352;
  const x = 14 + (rest ? 320*(index%6) : 164 + state*274);
  const y = rest ? 95 + 504*Math.floor(index/6) : 120 + 366*index;
  canvas.width = width;
  canvas.height = height;
  canvas.getContext('2d')!.drawImage(img,x,y,width,height,0,0,width,height);
}

function draw() {
  if (!raf && actor && !document.hidden) raf = requestAnimationFrame(frame);
}

function frame(now: number) {
  raf = 0;
  if (!engine || !actor || document.hidden) return;
  const still = reduce.matches;
  const dt = still ? 0 : Math.min(.05, (now-last)/1000);
  last = now;
  phase += dt;
  if (touring && phase >= (state ? 2.45 : 1.25)) {
    if (state + 1 < sequence.length) pose(state+1,true);
    else pose(1,false);
  }
  const t = actor.frame.time;
  const walk = travelling && !still;
  actor.model.root.position.x = walk ? .4 * Math.sin(t*1.6) : 0;
  actor.frame.reduced = still;
  if (still) actor.moods.snap();
  const u = Math.min(1, phase / 1.15);
  engine.step(actor,dt,{
    night:shot.night, presence:state ? 1 : still ? .72 : u*u*(3-2*u),
    travel:{x:walk ? .64*Math.cos(t*1.6) : 0,y:0,z:0},
  });
  const scale = Math.min(2, Math.max(1.5, devicePixelRatio));
  engine.portrait(actor,shot,stage.clientWidth*scale,stage.clientHeight*scale);
  engine.copy(canvas);
  if (!still) draw();
}

async function open(i: number) {
  const key = ++revision;
  index = (i+list.length)%list.length;
  const entry = list[index];
  select.selectedIndex = index;
  at('idea').textContent = entry.idea;
  at('number').textContent = String(index+1).padStart(2,'0') + '   /   ' + entry.family.toUpperCase();
  at('tiles').querySelectorAll('button').forEach((b,j)=>pressed(b,j===index));
  shot.yaw = entry.angle;
  if (actor) disposeCandidate(actor.model);
  actor = undefined;
  if (engine) {
    const fresh = await createActor(entry);
    if (key !== revision) { disposeCandidate(fresh.model); return; }
    actor = fresh;
    last = performance.now();
  }
  pose(1,false);
}

function switchBatch(b: number, first: number) {
  batch = b;
  list = roster.filter(e=>e.batch===['Light shift','Day shift','After hours'][b]);
  tabs.forEach((tab,i) => { pressed(tab,i===b); sheets[i].hidden = i!==b; });
  select.replaceChildren();
  at('tiles').replaceChildren();
  at('film').scrollLeft = 0;
  list.forEach((entry,i)=>{
    select.add(new Option(entry.name,entry.id));
    const hit = document.createElement('button');
    hit.setAttribute('aria-label',entry.name);
    const height = 95 + 504 * Math.ceil(list.length / 6);
    Object.assign(hit.style,{
      left: (14+320*(i%6))/1934*100+'%', width:306/1934*100+'%',
      top:(95+504*Math.floor(i/6))/height*100+'%', height:493/height*100+'%',
    });
    hit.onclick = () => {
      void open(i);
      if (stage.getBoundingClientRect().top < 0) stage.scrollIntoView({block:'start'});
    };
    at('tiles').append(hit);
  });
  void open(first);
}

try {
  // Probe WebGL before constructing Three's renderer in a software-only viewer.
  const source = document.createElement('canvas');
  if (!source.getContext('webgl2', { antialias: true, alpha: true })) throw Error('No WebGL');
  engine = studio(source);
} catch {
  at('actions').hidden = true;
  at('hint').textContent = 'Pose sheets · choose a state';
  stage.style.cursor = 'auto';
  canvas.style.objectFit = 'contain';
}
tabs.forEach((tab,i)=>tab.onclick=()=>switchBatch(i,index));
at('prev').onclick = () => void open(index-1);
at('next').onclick = () => void open(index+1);
select.onchange = () => void open(select.selectedIndex);
at('play').onclick = () => pose(touring ? 1 : 0,!touring);
at('night').onclick = () => { shot.night = 1-shot.night; pressed(at('night'),!!shot.night); draw(); };
at('travel').onclick = () => { travelling = !travelling; pressed(at('travel'),travelling); draw(); };
at('closeup').onclick = () => {
  shot.close = !shot.close;
  shot.pitch = shot.close ? .045 : .113;
  pressed(at('closeup'),shot.close);
  draw();
};
let px = 0;
stage.onpointerdown = e => { stage.setPointerCapture(e.pointerId); px = e.clientX; };
stage.onpointermove = e => {
  if (!stage.hasPointerCapture(e.pointerId)) return;
  shot.yaw += (e.clientX - px)*.012;
  px = e.clientX;
  draw();
};
document.addEventListener('keydown',e=>{
  if (e.target === select || e.altKey || e.ctrlKey || e.metaKey) return;
  if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
    void open(index+(e.key==='ArrowLeft' ? -1 : 1));
    e.preventDefault();
  }
});
function preference() {
  at('play').hidden = at('travel').hidden = reduce.matches;
  if (reduce.matches) {
    travelling = false;
    pressed(at('travel'),false);
    touring = false;
    at('play').textContent = 'Play all';
  }
  draw();
}
reduce.onchange = preference;
document.onvisibilitychange = draw;
new ResizeObserver(draw).observe(stage);
preference();
switchBatch(0,list.findIndex(e=>e.id==='light-brocade'));
