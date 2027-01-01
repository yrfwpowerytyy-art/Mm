import * as THREE from 'three';
import RAPIER from '@dimforge/rapier3d-compat';
import { io } from 'socket.io-client';
import './style.css';

const $ = (id) => document.getElementById(id);
const canvas = $('game');
const scene = new THREE.Scene();
scene.background = new THREE.Color(0x101719);
scene.fog = new THREE.Fog(0x101719, 24, 105);
const camera = new THREE.PerspectiveCamera(58, innerWidth / innerHeight, 0.1, 180);
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(devicePixelRatio, 1.5));
renderer.setSize(innerWidth, innerHeight);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.12;

scene.add(new THREE.HemisphereLight(0xb9d7dc, 0x29221e, 1.65));
const keyLight = new THREE.DirectionalLight(0xffe0b0, 2.2);
keyLight.position.set(-14, 25, 12);
keyLight.castShadow = true;
keyLight.shadow.mapSize.set(1024, 1024);
keyLight.shadow.camera.left = -38; keyLight.shadow.camera.right = 38;
keyLight.shadow.camera.top = 38; keyLight.shadow.camera.bottom = -38;
scene.add(keyLight);
const stripLight = new THREE.PointLight(0x42d8c8, 24, 32);
stripLight.position.set(3, 5, -12); scene.add(stripLight);

let world, bikeBody, bikeMesh, frontWheel, rearWheel, rider, running = false, paused = false;
let socket = null, roomCode = '', isHost = false;
let elapsed = 0, checkpointIndex = 0, lastCheckpoint = new THREE.Vector3(0, 1.2, 8);
const input = { throttle: false, brake: false, leanLeft: false, leanRight: false };
const remotePlayers = new Map();
const clock = new THREE.Clock();
const tmpV = new THREE.Vector3();
const tmpQ = new THREE.Quaternion();

function mat(color, roughness = 0.78, metalness = 0.05) {
  return new THREE.MeshStandardMaterial({ color, roughness, metalness });
}
const concrete = mat(0x555b59), darkConcrete = mat(0x303638), yellow = mat(0xe4b72e, 0.58), black = mat(0x171c1d, 0.48, 0.35);
const teal = mat(0x21c8b4, 0.42, 0.35), rubber = mat(0x111314), white = mat(0xd9ded8, 0.5);
const metal = mat(0x89918d, 0.35, 0.72);

function addBox(name, x, y, z, sx, sy, sz, material, rotation = 0, physics = true) {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(sx, sy, sz), material);
  mesh.name = name; mesh.position.set(x, y, z); mesh.rotation.z = rotation;
  mesh.castShadow = true; mesh.receiveShadow = true; scene.add(mesh);
  if (physics && world) {
    const body = world.createRigidBody(RAPIER.RigidBodyDesc.fixed().setTranslation(x, y, z).setRotation({ x: 0, y: 0, z: Math.sin(rotation / 2), w: Math.cos(rotation / 2) }));
    world.createCollider(RAPIER.ColliderDesc.cuboid(sx / 2, sy / 2, sz / 2), body);
  }
  return mesh;
}
function makeGraffitiTexture(text, color) {
  const c = document.createElement('canvas'); c.width = 512; c.height = 256;
  const g = c.getContext('2d');
  g.fillStyle = '#24292a'; g.fillRect(0, 0, 512, 256);
  g.globalAlpha = 0.16; for (let i=0;i<900;i++){g.fillStyle=i%2?'#fff':'#000';g.fillRect(Math.random()*512,Math.random()*256,2,2);}
  g.globalAlpha = 1; g.translate(256,135); g.rotate(-0.06);
  g.font = '1000 86px Impact, sans-serif'; g.textAlign = 'center'; g.lineWidth = 13;
  g.strokeStyle = '#111'; g.strokeText(text,0,0); g.fillStyle = color; g.fillText(text,0,0);
  g.font = 'bold 19px sans-serif'; g.fillStyle = '#e8e4d8'; g.fillText('NO LIMITS  /  TRIALS CREW',0,48);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}
function addGraffiti(x,y,z,rotation,text,color) {
  const m = new THREE.Mesh(new THREE.PlaneGeometry(5.2,2.6), new THREE.MeshBasicMaterial({map:makeGraffitiTexture(text,color), side:THREE.DoubleSide}));
  m.position.set(x,y,z); m.rotation.y=rotation; scene.add(m);
}
function buildEnvironment() {
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(100,100), darkConcrete);
  floor.rotation.x=-Math.PI/2; floor.position.y=-0.12; floor.receiveShadow=true; scene.add(floor);
  const ground = world.createRigidBody(RAPIER.RigidBodyDesc.fixed().setTranslation(0,-0.18,0));
  world.createCollider(RAPIER.ColliderDesc.cuboid(50,0.18,50),ground);
  // Parking deck perimeter and structural columns.
  addBox('back-wall',0,4,-24,52,8,1.1,concrete);
  addBox('left-wall',-25,4,0,1.1,8,50,concrete);
  addBox('right-wall',25,4,0,1.1,8,50,concrete);
  addBox('far-wall',0,4,24,52,8,1.1,concrete);
  for(let z=-18;z<=18;z+=12) for(let x of [-18,18]) addBox('pillar',x,3.3,z,1.4,6.6,1.4,darkConcrete);
  for(let x=-20;x<=20;x+=10) {
    const stripe = new THREE.Mesh(new THREE.BoxGeometry(0.13,0.025,42),yellow);
    stripe.position.set(x,0.012,0); scene.add(stripe);
  }
  // Parking ramps and rideable obstacles.
  addBox('ramp-a',-7,0.62,1,7,0.9,8,concrete,-0.20);
  addBox('ramp-b',6,0.48,-7,7,0.8,7,concrete,0.22);
  addBox('platform',0,1.05,-14,8,1.2,5,metal);
  addBox('step-low',-13,0.28,-8,3.5,0.55,3.5,yellow);
  addBox('step-high',-13,0.8,-12,3.5,1.6,3.5,concrete);
  addBox('beam',12,0.45,7,9,0.65,1.1,metal,0.05);
  addBox('container',14,1.1,-15,5,2.2,6,teal);
  addBox('container-top',14,2.35,-15,5.2,0.18,6.2,yellow);
  addBox('pipe-a',-2,0.36,-4,5,0.5,0.5,metal,0.04);
  addBox('pipe-b',2,0.62,-10,5,0.5,0.5,metal,-0.04);
  // Low concrete blocks, barriers and traffic props.
  for(let i=0;i<5;i++) addBox('barrier',-19+i*2.1,0.45,12,1.7,0.9,0.65,i%2?yellow:black);
  for(let i=0;i<4;i++) addBox('crate',19,0.45+i*0.9,-4+i*2,1.4,0.9,1.4,i%2?concrete:yellow);
  // Ceiling beams and fluorescent strips.
  for(let z=-18;z<=18;z+=12) addBox('ceiling-beam',0,7.5,z,49,0.35,0.55,darkConcrete);
  for(let x of [-16,0,16]) {
    const lamp = new THREE.Mesh(new THREE.BoxGeometry(7,0.08,0.35),new THREE.MeshBasicMaterial({color:0xb8fff4}));
    lamp.position.set(x,7.18,-3); scene.add(lamp);
    const glow = new THREE.PointLight(0x8be9df,12,18); glow.position.set(x,6.8,-3); scene.add(glow);
  }
  addGraffiti(-24.35,4,-10,Math.PI/2,'RIDE FREE','#e8bd39');
  addGraffiti(24.35,4,8,-Math.PI/2,'NO BRAKES','#32d7c2');
  addGraffiti(0,4.2,-23.35,0,'CONCRETE CLUB','#f06a4e');
  addGraffiti(-12,2.3,23.35,Math.PI,'TRIALS ONLY','#d6e8df');
  // Sticker-like decals on the floor.
  for(let i=0;i<18;i++) {
    const decal = new THREE.Mesh(new THREE.CircleGeometry(0.18+Math.random()*0.22,18),new THREE.MeshBasicMaterial({color:[0x21c8b4,0xe4b72e,0xe66a4d][i%3],transparent:true,opacity:0.72}));
    decal.rotation.x=-Math.PI/2; decal.position.set(-20+Math.random()*40,0.012,-20+Math.random()*40); scene.add(decal);
  }
  // Checkpoint gates.
  for(let i=0;i<5;i++) {
    const z=8-i*7.5, x=i%2===0?0:8;
    const gate=new THREE.Group(); gate.position.set(x,0.1,z);
    const poleMat=new THREE.MeshStandardMaterial({color:0x21c8b4,emissive:0x0b625a,emissiveIntensity:0.8});
    const p1=new THREE.Mesh(new THREE.BoxGeometry(0.12,2.8,0.12),poleMat);p1.position.set(-2.2,1.4,0);
    const p2=p1.clone();p2.position.x=2.2;
    const top=new THREE.Mesh(new THREE.BoxGeometry(4.5,0.12,0.12),yellow);top.position.y=2.8;
    gate.add(p1,p2,top);scene.add(gate);
  }
}
function createBike() {
  const bodyDesc=RAPIER.RigidBodyDesc.dynamic().setTranslation(0,1.18,8).setLinearDamping(0.22).setAngularDamping(1.7).enabledRotations(true,true,true);
  bikeBody=world.createRigidBody(bodyDesc);
  world.createCollider(RAPIER.ColliderDesc.cuboid(0.48,0.24,0.88).setMass(82),bikeBody);
  const root=new THREE.Group(); scene.add(root);
  const frame=new THREE.Mesh(new THREE.BoxGeometry(0.22,0.2,1.25),teal); frame.position.y=0.1; root.add(frame);
  const tank=new THREE.Mesh(new THREE.BoxGeometry(0.48,0.34,0.55),yellow);tank.position.set(0,0.31,-0.05);root.add(tank);
  const seat=new THREE.Mesh(new THREE.BoxGeometry(0.36,0.12,0.58),black);seat.position.set(0,0.48,0.4);root.add(seat);
  const engine=new THREE.Mesh(new THREE.BoxGeometry(0.42,0.43,0.43),metal);engine.position.set(0,-0.08,0.18);root.add(engine);
  const forkMat=metal;
  function wheel(z) {
    const group=new THREE.Group();group.position.set(0,-0.38,z);root.add(group);
    const tire=new THREE.Mesh(new THREE.TorusGeometry(0.43,0.105,12,28),rubber);tire.rotation.y=Math.PI/2;group.add(tire);
    const hub=new THREE.Mesh(new THREE.CylinderGeometry(0.12,0.12,0.16,16),metal);hub.rotation.z=Math.PI/2;group.add(hub);
    for(let i=0;i<8;i++){const spoke=new THREE.Mesh(new THREE.BoxGeometry(0.025,0.72,0.025),white);spoke.rotation.z=i*Math.PI/4;group.add(spoke);}
    return group;
  }
  rearWheel=wheel(0.72);frontWheel=wheel(-0.78);
  const fork=new THREE.Mesh(new THREE.BoxGeometry(0.1,0.9,0.1),forkMat);fork.position.set(0,-0.05,-0.7);fork.rotation.x=-0.25;root.add(fork);
  const handle=new THREE.Mesh(new THREE.CylinderGeometry(0.035,0.035,0.72,10),black);handle.rotation.z=Math.PI/2;handle.position.set(0,0.45,-0.75);root.add(handle);
  rider=new THREE.Group();rider.position.set(0,0.58,0.22);root.add(rider);
  const torso=new THREE.Mesh(new THREE.CapsuleGeometry(0.23,0.52,4,8),black);torso.rotation.x=-0.35;torso.position.set(0,0.26,0.02);rider.add(torso);
  const helmet=new THREE.Mesh(new THREE.SphereGeometry(0.22,16,12),yellow);helmet.position.set(0,0.72,-0.22);rider.add(helmet);
  const visor=new THREE.Mesh(new THREE.BoxGeometry(0.28,0.09,0.12),black);visor.position.set(0,0.73,-0.39);rider.add(visor);
  const armGeo=new THREE.CapsuleGeometry(0.075,0.42,3,7);
  for(let s of [-1,1]){const arm=new THREE.Mesh(armGeo,teal);arm.position.set(s*0.25,0.35,-0.28);arm.rotation.x=-0.8;arm.rotation.z=s*0.28;rider.add(arm);}
  bikeMesh=root;
}
function resetBike() {
  bikeBody.setTranslation({x:lastCheckpoint.x,y:lastCheckpoint.y,z:lastCheckpoint.z},true);
  bikeBody.setRotation({x:0,y:0,z:0,w:1},true);
  bikeBody.setLinvel({x:0,y:0,z:0},true);bikeBody.setAngvel({x:0,y:0,z:0},true);
}
function updateBike(dt) {
  const p=bikeBody.translation(), q=bikeBody.rotation();
  const rot=new THREE.Quaternion(q.x,q.y,q.z,q.w);
  const forward=new THREE.Vector3(0,0,-1).applyQuaternion(rot);
  const right=new THREE.Vector3(1,0,0).applyQuaternion(rot);
  const speed=bikeBody.linvel();
  const throttle=input.throttle?1:0, brake=input.brake?1:0;
  bikeBody.addForce({x:forward.x*(throttle*155-brake*75),y:0,z:forward.z*(throttle*155-brake*75)},true);
  const lean=(input.leanRight?1:0)-(input.leanLeft?1:0);
  bikeBody.addTorque({x:0,y:lean*26,z:-lean*31},true);
  // Active upright assistance with enough freedom to lean and land.
  const up=new THREE.Vector3(0,1,0).applyQuaternion(rot);
  bikeBody.addTorque({x:(up.z*23)-speed.x*0.9,y:0,z:(-up.x*23)-speed.z*0.45},true);
  // Two raycast suspension points keep the bike planted over uneven geometry.
  for(const z of [-0.73,0.72]) {
    const origin={x:p.x,y:p.y-0.02,z:p.z+z};
    const ray=new RAPIER.Ray(origin,{x:0,y:-1,z:0});
    const hit=world.castRay(ray,0.9,true);
    if(hit) {
      const compression=0.9-hit.toi;
      const verticalForce=Math.max(0,compression*1050-speed.y*65);
      bikeBody.addForceAtPoint({x:0,y:verticalForce,z:0},origin,true);
    }
  }
  const v=Math.hypot(speed.x,speed.z);
  $('speed').innerHTML=Math.round(v*3.6)+' <small>KM/H</small>';
  bikeMesh.position.set(p.x,p.y,p.z);bikeMesh.quaternion.copy(rot);
  const spin=v*dt*2.6;
  rearWheel.rotation.x-=spin;frontWheel.rotation.x-=spin;
  if(p.y<-4 || Math.abs(p.x)>32 || Math.abs(p.z)>32) { resetBike(); showToast('BIKE RESET'); }
  const cp=[{x:0,z:8},{x:8,z:0.5},{x:0,z:-7},{x:-7,z:-14},{x:0,z:-20}][checkpointIndex];
  if(cp && Math.hypot(p.x-cp.x,p.z-cp.z)<2.8) {
    checkpointIndex=Math.min(4,checkpointIndex+1);
    lastCheckpoint.set(p.x,Math.max(1.1,p.y),p.z);
    $('checkpoint').textContent='CHECKPOINT '+String(checkpointIndex+1).padStart(2,'0')+' / 05';
    showToast('CHECKPOINT SAVED');
  }
  // Chase camera, damped for a cinematic but readable view.
  const desired=new THREE.Vector3(p.x+right.x*3.6-forward.x*6.4,p.y+3.1,p.z+right.z*3.6-forward.z*6.4);
  camera.position.lerp(desired,1-Math.pow(0.001,dt));
  const look=new THREE.Vector3(p.x,p.y+0.65,p.z);
  camera.lookAt(look);
}
function showToast(message) {
  const el=$('toast');el.textContent=message;el.classList.add('show');
  clearTimeout(showToast.timer);showToast.timer=setTimeout(()=>el.classList.remove('show'),1500);
}
function startGame() {
  $('menu').classList.add('hidden');$('coop-screen').classList.add('hidden');$('pause-screen').classList.add('hidden');
  $('hud').classList.remove('hidden');running=true;paused=false;elapsed=0;checkpointIndex=0;
  lastCheckpoint.set(0,1.2,8);resetBike();clock.getDelta();
}
function pauseGame() {paused=true;$('pause-screen').classList.remove('hidden');}
function resumeGame() {paused=false;$('pause-screen').classList.add('hidden');clock.getDelta();}
function setInput(name,value){if(name in input)input[name]=value;}
function setupControls() {
  addEventListener('keydown',e=>{const k=e.key.toLowerCase();if(k==='w'||k==='arrowup')setInput('throttle',true);if(k==='s'||k==='arrowdown')setInput('brake',true);if(k==='a'||k==='arrowleft')setInput('leanLeft',true);if(k==='d'||k==='arrowright')setInput('leanRight',true);if(k==='escape'&&running)paused?resumeGame():pauseGame();});
  addEventListener('keyup',e=>{const k=e.key.toLowerCase();if(k==='w'||k==='arrowup')setInput('throttle',false);if(k==='s'||k==='arrowdown')setInput('brake',false);if(k==='a'||k==='arrowleft')setInput('leanLeft',false);if(k==='d'||k==='arrowright')setInput('leanRight',false);});
  document.querySelectorAll('[data-control]').forEach(btn=>{
    const key=btn.dataset.control;
    const down=e=>{e.preventDefault();setInput(key,true);btn.classList.add('active');};
    const up=e=>{e.preventDefault();setInput(key,false);btn.classList.remove('active');};
    btn.addEventListener('pointerdown',down);btn.addEventListener('pointerup',up);btn.addEventListener('pointercancel',up);btn.addEventListener('pointerleave',up);
  });
  $('solo').onclick=startGame;
  $('coop').onclick=()=>$('coop-screen').classList.remove('hidden');
  $('pause').onclick=pauseGame;$('resume').onclick=resumeGame;$('restart').onclick=()=>{checkpointIndex=0;lastCheckpoint.set(0,1.2,8);resetBike();resumeGame();};
  $('back-menu').onclick=()=>{running=false;paused=false;$('hud').classList.add('hidden');$('pause-screen').classList.add('hidden');$('menu').classList.remove('hidden');};
  $('coop-back').onclick=()=>$('coop-screen').classList.add('hidden');
  $('host-room').onclick=()=>connectRoom(true);$('join-room').onclick=()=>connectRoom(false);
}
function connectRoom(host) {
  roomCode=$('room-code').value.trim().toUpperCase()||'GARAGE3';isHost=host;
  $('network-status').textContent='CONNECTING...';
  try {
    socket=io(import.meta.env.VITE_MULTIPLAYER_URL||location.origin,{transports:['websocket','polling'],timeout:5000});
    socket.on('connect',()=>{socket.emit('join-room',{room:roomCode,host});$('network-status').textContent='CONNECTED — ROOM '+roomCode;showToast('ROOM CONNECTED');startGame();});
    socket.on('room-state',state=>{(state.players||[]).forEach(player=>{if(player.id!==socket.id)updateRemote(player);});});
    socket.on('player-update',updateRemote);
    socket.on('player-left',id=>{const obj=remotePlayers.get(id);if(obj){scene.remove(obj);remotePlayers.delete(id);}});
    socket.on('room-full',()=>{$('network-status').textContent='ROOM FULL — MAX 3 PLAYERS';socket.disconnect();});
    socket.on('connect_error',()=>{$('network-status').textContent='SERVER NOT AVAILABLE — DEPLOY /server FIRST';});
  } catch(e) {$('network-status').textContent='MULTIPLAYER SERVER UNAVAILABLE';}
}
function updateRemote(player) {
  if(!player?.id)return;
  let obj=remotePlayers.get(player.id);
  if(!obj){obj=new THREE.Group();const body=new THREE.Mesh(new THREE.BoxGeometry(.65,.35,1.3),mat(player.color||0xe46b4f));obj.add(body);const wheelMat=new THREE.Mesh(new THREE.TorusGeometry(.36,.09,8,18),rubber);for(let z of [-.48,.48]){const w=new THREE.Mesh(wheelMat);w.rotation.y=Math.PI/2;w.position.set(0,-.3,z);obj.add(w);}scene.add(obj);remotePlayers.set(player.id,obj);}
  if(player.position)obj.position.set(player.position.x,player.position.y,player.position.z);
  if(player.rotation)obj.quaternion.set(player.rotation.x,player.rotation.y,player.rotation.z,player.rotation.w);
}
function renderLoop() {
  requestAnimationFrame(renderLoop);
  const dt=Math.min(clock.getDelta(),0.033);
  if(running&&!paused&&world&&bikeBody) {
    elapsed+=dt;world.timestep=dt;world.step();updateBike(dt);
    if(socket?.connected){const p=bikeBody.translation(),q=bikeBody.rotation();socket.emit('player-update',{room:roomCode,position:p,rotation:q});}
  }
  renderer.render(scene,camera);
}
async function init() {
  await RAPIER.init();
  world=new RAPIER.World({x:0,y:-9.81,z:0});
  world.timestep=1/60;
  buildEnvironment();createBike();setupControls();
  camera.position.set(0,4,15);camera.lookAt(0,1,0);
  $('loading').classList.add('hidden');
  renderLoop();
}
addEventListener('resize',()=>{camera.aspect=innerWidth/innerHeight;camera.updateProjectionMatrix();renderer.setSize(innerWidth,innerHeight);renderer.setPixelRatio(Math.min(devicePixelRatio,1.5));});
init().catch(err=>{console.error(err);$('loading').innerHTML='<b>COULD NOT START THE GAME</b><p>Reload the page and check WebGL support.</p>';});
