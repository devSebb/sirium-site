// Make the contact sheet from the same live actors as the detail view.
// Usage: node tools/performances.mjs .vite/light.png "Light shift" [--night] [--portrait] [--audit] [--poses] [--reduced]
import { writeFileSync } from 'node:fs';
import { base, launch } from './steward-capture.mjs';

const [out, batch, ...flags] = process.argv.slice(2);
if (!out || !batch) throw Error('Supply the output PNG and the batch name.');
const settings = {
  night: Number(flags.includes('--night')), close: flags.includes('--portrait'),
  portable: out.endsWith('.webp'), audit: flags.includes('--audit'), poses: flags.includes('--poses'), reduced: flags.includes('--reduced'),
};
if (settings.poses && settings.audit) throw Error('Use --audit on the full figure sheet.');
const browser = await launch();
const errors = [];
try {
  const page = await browser.newPage();
  await page.routeWebSocket('**/*', () => {});
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text().slice(0,500)); });
  // Use the workshop's styles and fonts, without booting the grid and its worker.
  await page.route('**/companions.html?html-proxy*', route => route.fulfill({contentType:'text/javascript', body:''}));
  page.on('requestfailed', req=>console.warn('Request failed',req.url(),req.failure()?.errorText));
  await page.goto(base + '/companions.html');
  const entries = await page.evaluate(async ({batch, settings}) => {
    const { roster, disposeCandidate } = await import('/src/gl/candidates/roster.ts');
    const { studio, createActor } = await import('/src/companions.ts');
    const list = roster.filter(e => e.batch === batch);
    if (!list.length || list.some(e => e.pending || !e.live)) throw Error('Missing live model in ' + batch);
    await Promise.all([document.fonts.load('24px Inter'),document.fonts.load('18px Tech')]);
    const engine = studio();
    const moods = ['arriving','idle','listening','thinking','speaking','needs-you','approved','unbound'];
    const columns = settings.poses ? moods.length : 6;
    const width = settings.poses ? (settings.portable ? 260 : 172) : 306;
    const height = settings.close ? width : settings.poses ? (settings.portable ? 352 : 220) : 428;
    const gap = 14, header = settings.poses ? 120 : 95, pitch = height + (settings.poses ? 14 : 76);
    const margin = settings.poses ? 164 : 0;
    const board = document.createElement('canvas');
    board.width = margin + gap + columns * (width + gap);
    board.height = header + (settings.poses ? list.length : Math.ceil(list.length / columns)) * pitch;
    const ctx = board.getContext('2d');
    ctx.fillStyle = '#191714';
    ctx.fillRect(0,0,board.width,board.height);
    ctx.fillStyle = '#f8edd7';
    ctx.font = '36px Inter';
    ctx.fillText(batch, gap,58);
    ctx.fillStyle = '#e6ba7e';
    ctx.textAlign = 'right';
    ctx.font = '19px Tech';
    ctx.fillText('SIRIUM   /   LIVE 3D     +     '+(settings.close ? 'DETAIL' : settings.night ? 'NIGHT' : 'DAY'),board.width-gap,55);
    ctx.textAlign = 'left';
    if (settings.poses) for (const [j,mood] of moods.entries()) {
      ctx.fillText(mood === 'unbound' ? 'AWAY' : mood.toUpperCase(), margin + gap + j * (width+gap), 101);
    }
    const scratch = document.createElement('canvas');
    window.proofs = { list, engine, createActor, board, scratch, ctx, width, height, gap, header, pitch, columns, settings, moods, margin, disposeCandidate };
    return list.map(e => e.id);
  }, {batch, settings});
  const stats = [];
  for (const [i,id] of entries.entries()) {
    const issues = errors.length;
    const result = await page.evaluate(async (i) => {
      const {list,engine,createActor,disposeCandidate,moods,margin,scratch,ctx,width,height,gap,header,pitch,columns,settings} = window.proofs;
      const e=list[i];
      const actor=await createActor(e);
      const {root}=actor.model;
      const shot={yaw:e.angle,pitch:settings.close ? .045 : .113,night:settings.night,far:false,close:settings.close};
      if (settings.poses) {
        const y=header+i*pitch;
        ctx.fillStyle='#f8edd7';
        ctx.font='21px Inter';
        ctx.fillText(e.name,gap,y+height/2,margin-12);
        const poses=new Map();
        for (const [j,state] of moods.entries()) {
          const arriving=state==='arriving';
          actor.moods.set(arriving ? 'idle' : state);
          const options={night:settings.night,presence:arriving ? .67 : 1,reduced:settings.reduced};
          if(settings.reduced) {
            actor.moods.snap();
            engine.step(actor,0,options);
          } else {
            for (let k=0;k<(j===6 ? 16 : 34);k++) engine.step(actor,1/30,options);
          }
          engine.portrait(actor,shot,width,height);
          engine.copy(scratch);
          ctx.drawImage(scratch,margin+gap+j*(width+gap),y);
          if (!arriving) {
            const key = scratch.toDataURL();
            if (poses.has(key)) console.error(e.id + ' repeats ' + poses.get(key) + ' for ' + state);
            poses.set(key, state);
          }
        }
        disposeCandidate(actor.model);
        return {id:e.id, distinct:poses.size};
      }
      engine.run(actor,2.6,{night:settings.night,reduced:settings.reduced});
      engine.portrait(actor,shot,width*2,height*2);
      engine.copy(scratch);
      const x=gap+i%columns*(width+gap),y=header+Math.floor(i/columns)*pitch;
      ctx.drawImage(scratch,x,y,width,height);
      ctx.fillStyle='#e6ba7e';
      ctx.font='19px Tech';
      ctx.fillText(String(i+1).padStart(2,'0'),x,y+height+29);
      ctx.fillStyle='#f8edd7';
      ctx.font='24px Inter';
      ctx.fillText(e.name,x+40,y+height+29,width-40);
      ctx.fillStyle='#c9b79e';
      ctx.font='16px Tech';
      ctx.fillText(e.family,x+40,y+height+52,width-40);
      if (engine.renderer.getContext().isContextLost()) throw Error('Lost WebGL context on '+e.id);
      const {calls,triangles}=settings.audit ? engine.measure() : engine.renderer.info.render;
      // These are diagnostics only. Some shaders deform the mesh or mask out a larger proxy.
      const bounds = {radius:0,top:-Infinity,bottom:Infinity};
      let construction;
      if(settings.audit) {
        // Warm imports separately so network latency isn't charged as construction.
        const before=performance.now();
        const warm = await e.create();
        construction=performance.now()-before;
        disposeCandidate(warm);
        const p=root.position.clone(), m=root.matrix.clone(), world=m.clone();
        for (const [j,mood] of ['idle','listening','thinking','speaking','needs-you','approved','unbound','idle'].entries()){
          actor.moods.set(mood);
          actor.moods.snap();
          const travel={x:j===7 ? .64 : 0,y:0,z:0};
          engine.step(actor,.04,{travel,look:{yaw:j%2 ? .53 : -.47,pitch:.2}});
          root.updateMatrixWorld(true);
          root.traverseVisible(node=>{
            // Vertex-displaced effects need a separate visual check. Only measure CPU positions here.
            if (!node.isMesh || !node.material.visible || node.geometry.type==='PlaneGeometry' || node.material.isShaderMaterial &&
              !/vec4\(\s*position\s*,/.test(node.material.vertexShader)) return;
            const a=node.geometry.attributes.position;
            const instances=node.isInstancedMesh?node.count:1;
            for(let k=0;k<instances;k++){
              if(node.isInstancedMesh){node.getMatrixAt(k,m);world.multiplyMatrices(node.matrixWorld,m)}
              else world.copy(node.matrixWorld);
              for(let v=0;v<a.count;v++) {
                node.getVertexPosition(v,p).applyMatrix4(world);
                bounds.radius=Math.max(bounds.radius,p.x*p.x+p.z*p.z);
                bounds.top=Math.max(bounds.top,p.y);
                bounds.bottom=Math.min(bounds.bottom,p.y);
              }
            }
          });
        }
        bounds.radius=Math.sqrt(bounds.radius);
        for(const [key,value] of Object.entries(bounds)) bounds[key]=+value.toFixed(3);
      }
      disposeCandidate(actor.model);
      return {id:e.id,calls,triangles,...(settings.audit ? {cpuBounds:bounds,ms:+construction.toFixed(1)} : {})};
    }, i);
    stats.push(result);
    if (errors.length !== issues) console.error(id, errors.slice(issues));
  }
  const url=await page.evaluate(()=>{
    const {board,settings}=window.proofs;
    return settings.portable ? board.toDataURL('image/webp', settings.poses ? .89 : .96) : board.toDataURL();
  });
  writeFileSync(out,Buffer.from(url.split(',')[1],'base64'));
  if (settings.audit) writeFileSync(out+'.json',JSON.stringify(stats,null,2)+'\n');
  console.log(batch,entries.length,'models',out);
  if(errors.length)throw Error(errors.slice(0,3).join('\n'));
} finally { await browser.close(); }
