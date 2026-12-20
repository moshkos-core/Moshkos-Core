/*
    ragdoll_background.js
    Uses global THREE and CANNON libraries.
    Features:
    - "Kick the Buddy"-inspired 3D plush ragdoll character wearing a Royal Purple shirt
    - Collision-isolated limb groups (zero self-collision jitter)
    - Smooth mouse & touch grabbing with capped impulse throwing
    - Shared world & weapon simulation loop (Bomb, Anvil, Shock Orb, Homing Rocket)
*/

const THREE = window.THREE;
const CANNON = window.CANNON;

var scene, camera, renderer, world;
var ragdolls = [];
var walls = [];
var boundaries = [];
var mouseBody;
var mouseConstraintConnection = null;
var lastTime;
window.lastInteractionTime = Date.now();

// Weapon system globals (shared with tnt.js)
var grenades = [];
var draggedGrenade = null;
var tntBounds = { bottom: -10, top: 10, left: -20, right: 20 };
var mouseVelocity = new (window.THREE ? window.THREE.Vector3 : Object)();
var lastMousePos = { x: 0, y: 0, copy(v) { this.x = v.x; this.y = v.y; } };

function getBuddyMaterials() {
    if (BuddyRagdoll._mats) return BuddyRagdoll._mats;
    BuddyRagdoll._mats = {
        burlap: new THREE.MeshStandardMaterial({
            color: 0xd2ad7e,
            roughness: 0.88,
            metalness: 0.04
        }),
        burlapDark: new THREE.MeshStandardMaterial({
            color: 0xb78f5f,
            roughness: 0.9,
            metalness: 0.04
        }),
        purpleShirt: new THREE.MeshStandardMaterial({
            color: 0x6d28d9,
            roughness: 0.65,
            metalness: 0.08
        }),
        purpleTrim: new THREE.MeshStandardMaterial({
            color: 0x581c87,
            roughness: 0.6,
            metalness: 0.1
        }),
        purpleCollar: new THREE.MeshStandardMaterial({
            color: 0x9333ea,
            roughness: 0.55,
            metalness: 0.12
        }),
        denim: new THREE.MeshStandardMaterial({
            color: 0x26314a,
            roughness: 0.78,
            metalness: 0.06
        }),
        buttonBlack: new THREE.MeshStandardMaterial({
            color: 0x110e17,
            roughness: 0.25,
            metalness: 0.35
        }),
        stitchThread: new THREE.MeshStandardMaterial({
            color: 0x2c2219,
            roughness: 0.9
        }),
        whiteThread: new THREE.MeshBasicMaterial({
            color: 0xf8fafc
        }),
        shoeDark: new THREE.MeshStandardMaterial({
            color: 0x1a1523,
            roughness: 0.6,
            metalness: 0.15
        })
    };
    return BuddyRagdoll._mats;
}

class BuddyRagdoll {
    constructor(position) {
        this.parts = {};
        this.constraints = [];
        this.rootPosition = position;
        this.isLiving = true;
        this.currentState = 'IDLE';
        this.damagePoints = 0;
        this.nextDripAt = 0;
        this.physics = new RagdollPhysics(this);
        this.resetMaterialsToClean();
        this.createRagdoll();
    }

    resetMaterialsToClean() {
        const mats = getBuddyMaterials();
        mats.burlap.color.setHex(0xd2ad7e);
        mats.burlap.emissive.setHex(0x000000);
        mats.burlapDark.color.setHex(0xb78f5f);
        mats.purpleShirt.color.setHex(0x6d28d9);
        mats.purpleShirt.emissive.setHex(0x000000);
    }

    updateDamageTint() {
        const mats = getBuddyMaterials();
        const ratio = Math.min(1, this.damagePoints / 120);
        // Gradually stain burlap & shirt darker crimson/purple as Buddy accumulates damage
        const cleanBurlap = new THREE.Color(0xd2ad7e);
        const hurtBurlap = new THREE.Color(0xa85f55);
        mats.burlap.color.copy(cleanBurlap).lerp(hurtBurlap, ratio * 0.72);
        mats.burlap.emissive.setRGB(0.14 * ratio, 0.01 * ratio, 0.01 * ratio);

        const cleanDark = new THREE.Color(0xb78f5f);
        const hurtDark = new THREE.Color(0x8a473f);
        mats.burlapDark.color.copy(cleanDark).lerp(hurtDark, ratio * 0.72);

        const cleanShirt = new THREE.Color(0x6d28d9);
        const hurtShirt = new THREE.Color(0x4c1238);
        mats.purpleShirt.color.copy(cleanShirt).lerp(hurtShirt, ratio * 0.75);
        mats.purpleShirt.emissive.setRGB(0.12 * ratio, 0, 0.03 * ratio);
    }

    restoreDamage(points) {
        this.damagePoints = Math.max(0, points || 0);
        this.updateDamageTint();
        const scarCount = Math.min(28, Math.floor(this.damagePoints / 4));
        const partList = Object.values(this.parts);
        for (let i = 0; i < scarCount; i++) {
            const p = partList[i % partList.length];
            if (p && p.body) {
                addDamageDecal(this, p, {
                    x: p.body.position.x + (Math.random() - 0.5) * 0.4,
                    y: p.body.position.y + (Math.random() - 0.5) * 0.5
                }, { ratio: Math.min(1, this.damagePoints / 120) });
            }
        }
    }

    createRagdoll() {
        const mats = getBuddyMaterials();
        const physMat = new CANNON.Material({ friction: 0.65, restitution: 0.12 });

        // Group 2 collides ONLY with world boundaries & weapons (Group 1), NEVER with other ragdoll limbs!
        const createPart = (group, halfExtents, x, y, mass, isSphere = false) => {
            scene.add(group);

            const shape = isSphere
                ? new CANNON.Sphere(halfExtents[0])
                : new CANNON.Box(new CANNON.Vec3(halfExtents[0], halfExtents[1], halfExtents[2]));

            const body = new CANNON.Body({
                mass,
                position: new CANNON.Vec3(x, y, 0),
                material: physMat,
                collisionFilterGroup: 2,
                collisionFilterMask: 1
            });
            body.addShape(shape);
            body.linearDamping = 0.38;
            body.angularDamping = 0.58;
            world.addBody(body);

            return { mesh: group, body };
        };

        const pos = this.rootPosition;
        const Y = pos.y;

        // 1. HEAD — Cute round burlap plush head with button eyes & stitched smile
        const headGroup = new THREE.Group();
        const headBall = new THREE.Mesh(new THREE.SphereGeometry(0.43, 24, 20), mats.burlap);
        headBall.scale.set(1.04, 0.96, 0.96);
        headGroup.add(headBall);

        // Center cloth seam stitches on forehead
        for (let i = 0; i < 4; i++) {
            const st = new THREE.Mesh(new THREE.BoxGeometry(0.055, 0.02, 0.03), mats.stitchThread);
            st.position.set(0, 0.20 + i * 0.06, 0.39 - i * 0.035);
            headGroup.add(st);
        }

        // Cute plush round ears
        [-0.42, 0.42].forEach(earX => {
            const ear = new THREE.Mesh(new THREE.SphereGeometry(0.11, 12, 10), mats.burlapDark);
            ear.scale.set(0.75, 1.0, 0.75);
            ear.position.set(earX, 0.0, 0);
            headGroup.add(ear);
        });

        // Glossy black button eyes with white X-thread stitches (and hurt crimson flash!)
        this.hurtOverlays = [];
        this.hurtUntil = 0;
        this.damageMarks = [];
        [-0.145, 0.145].forEach(eyeX => {
            const btn = new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.075, 0.035, 16), mats.buttonBlack);
            btn.rotation.x = Math.PI / 2;
            btn.position.set(eyeX, 0.06, 0.40);
            headGroup.add(btn);

            const t1 = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.014, 0.015), mats.whiteThread);
            t1.position.set(eyeX, 0.06, 0.42);
            t1.rotation.z = Math.PI / 4;
            headGroup.add(t1);

            const t2 = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.014, 0.015), mats.whiteThread);
            t2.position.set(eyeX, 0.06, 0.42);
            t2.rotation.z = -Math.PI / 4;
            headGroup.add(t2);

            const hurtMat = new THREE.MeshBasicMaterial({ color: 0xef4444 });
            const hx1 = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.024, 0.02), hurtMat);
            hx1.position.set(eyeX, 0.06, 0.435);
            hx1.rotation.z = Math.PI / 4;
            hx1.visible = false;
            headGroup.add(hx1);

            const hx2 = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.024, 0.02), hurtMat);
            hx2.position.set(eyeX, 0.06, 0.435);
            hx2.rotation.z = -Math.PI / 4;
            hx2.visible = false;
            headGroup.add(hx2);
            this.hurtOverlays.push(hx1, hx2);
        });

        // Stitched curved Buddy smile
        const smilePts = [
            [-0.16, -0.09, 0.39, 0.4],
            [-0.08, -0.14, 0.41, 0.2],
            [0.0, -0.155, 0.415, 0],
            [0.08, -0.14, 0.41, -0.2],
            [0.16, -0.09, 0.39, -0.4]
        ];
        smilePts.forEach(([sx, sy, sz, rot]) => {
            const seg = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.02, 0.025), mats.stitchThread);
            seg.position.set(sx, sy, sz);
            seg.rotation.z = rot;
            headGroup.add(seg);

            const tick = new THREE.Mesh(new THREE.BoxGeometry(0.016, 0.048, 0.025), mats.stitchThread);
            tick.position.set(sx, sy, sz);
            tick.rotation.z = rot;
            headGroup.add(tick);
        });

        const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.17, 0.22, 14), mats.burlapDark);
        neck.position.set(0, -0.39, 0);
        headGroup.add(neck);

        this.parts.head = createPart(headGroup, [0.43], pos.x, Y + 1.0, 1.4, true);

        // 2. TORSO — Plump rounded Purple Shirt + Denim Pelvis
        const bodyGroup = new THREE.Group();

        const shirtTorso = new THREE.Mesh(new THREE.CylinderGeometry(0.38, 0.44, 0.68, 20), mats.purpleShirt);
        shirtTorso.scale.set(1.06, 1.0, 0.72);
        shirtTorso.position.set(0, 0.16, 0);
        bodyGroup.add(shirtTorso);

        const shirtChest = new THREE.Mesh(new THREE.SphereGeometry(0.41, 20, 16), mats.purpleShirt);
        shirtChest.scale.set(1.08, 0.78, 0.74);
        shirtChest.position.set(0, 0.24, 0);
        bodyGroup.add(shirtChest);

        const collar = new THREE.Mesh(new THREE.TorusGeometry(0.20, 0.045, 10, 20), mats.purpleCollar);
        collar.rotation.x = Math.PI / 2;
        collar.position.set(0, 0.48, 0.02);
        bodyGroup.add(collar);

        const shirtHem = new THREE.Mesh(new THREE.CylinderGeometry(0.45, 0.45, 0.07, 20), mats.purpleTrim);
        shirtHem.scale.set(1.06, 1.0, 0.73);
        shirtHem.position.set(0, -0.17, 0);
        bodyGroup.add(shirtHem);

        const pantsTop = new THREE.Mesh(new THREE.CylinderGeometry(0.43, 0.39, 0.22, 18), mats.denim);
        pantsTop.scale.set(1.04, 1.0, 0.72);
        pantsTop.position.set(0, -0.29, 0);
        bodyGroup.add(pantsTop);

        const pelvis = new THREE.Mesh(new THREE.SphereGeometry(0.39, 18, 14), mats.denim);
        pelvis.scale.set(1.05, 0.62, 0.72);
        pelvis.position.set(0, -0.42, 0);
        bodyGroup.add(pelvis);

        this.parts.body = createPart(bodyGroup, [0.46, 0.54, 0.28], pos.x, Y, 11);

        // 3. ARMS — Purple short sleeves on upper arm -> warm stitched burlap forearms & plump hands
        const buildUpperArm = (sideX) => {
            const g = new THREE.Group();
            const sleeveCap = new THREE.Mesh(new THREE.SphereGeometry(0.165, 14, 12), mats.purpleShirt);
            sleeveCap.position.set(0, 0.22, 0);
            g.add(sleeveCap);

            const sleeve = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.175, 0.28, 14), mats.purpleShirt);
            sleeve.position.set(0, 0.11, 0);
            g.add(sleeve);

            const sleeveHem = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.18, 0.045, 14), mats.purpleTrim);
            sleeveHem.position.set(0, -0.02, 0);
            g.add(sleeveHem);

            const armCloth = new THREE.Mesh(new THREE.CylinderGeometry(0.125, 0.115, 0.26, 14), mats.burlap);
            armCloth.position.set(0, -0.14, 0);
            g.add(armCloth);

            const elbow = new THREE.Mesh(new THREE.SphereGeometry(0.115, 12, 10), mats.burlapDark);
            elbow.position.set(0, -0.25, 0);
            g.add(elbow);

            return createPart(g, [0.14, 0.26, 0.14], pos.x + sideX * 0.48, Y + 0.13, 1.4);
        };

        const buildLowerArm = (sideX) => {
            const g = new THREE.Group();
            const forearm = new THREE.Mesh(new THREE.CylinderGeometry(0.115, 0.105, 0.42, 14), mats.burlap);
            forearm.position.set(0, 0.03, 0);
            g.add(forearm);

            const wristStitch = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.11, 0.035, 12), mats.burlapDark);
            wristStitch.position.set(0, -0.15, 0);
            g.add(wristStitch);

            const hand = new THREE.Mesh(new THREE.SphereGeometry(0.145, 14, 12), mats.burlap);
            hand.scale.set(1.0, 1.12, 0.88);
            hand.position.set(0, -0.24, 0);
            g.add(hand);

            const thumb = new THREE.Mesh(new THREE.SphereGeometry(0.06, 10, 8), mats.burlapDark);
            thumb.position.set(-sideX * 0.11, -0.20, 0.05);
            g.add(thumb);

            return createPart(g, [0.12, 0.25, 0.12], pos.x + sideX * 0.48, Y - 0.36, 1.1);
        };

        this.parts.armLeftUpper = buildUpperArm(-1);
        this.parts.armRightUpper = buildUpperArm(1);
        this.parts.armLeftLower = buildLowerArm(-1);
        this.parts.armRightLower = buildLowerArm(1);

        // 4. LEGS — Denim pants + stitched cuffs + cute rounded shoes
        const buildUpperLeg = (sideX) => {
            const g = new THREE.Group();
            const hip = new THREE.Mesh(new THREE.SphereGeometry(0.175, 14, 12), mats.denim);
            hip.position.set(0, 0.28, 0);
            g.add(hip);

            const thigh = new THREE.Mesh(new THREE.CylinderGeometry(0.175, 0.155, 0.56, 14), mats.denim);
            g.add(thigh);

            const knee = new THREE.Mesh(new THREE.SphereGeometry(0.15, 14, 12), mats.denim);
            knee.position.set(0, -0.30, 0);
            g.add(knee);

            return createPart(g, [0.17, 0.30, 0.17], pos.x + sideX * 0.22, Y - 0.82, 2.8);
        };

        const buildLowerLeg = (sideX) => {
            const g = new THREE.Group();
            const shin = new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.135, 0.52, 14), mats.denim);
            shin.position.set(0, 0.03, 0);
            g.add(shin);

            const cuff = new THREE.Mesh(new THREE.CylinderGeometry(0.145, 0.145, 0.06, 14), mats.burlapDark);
            cuff.position.set(0, -0.20, 0);
            g.add(cuff);

            const foot = new THREE.Mesh(new THREE.SphereGeometry(0.165, 14, 12), mats.shoeDark);
            foot.scale.set(0.95, 0.68, 1.35);
            foot.position.set(0, -0.27, 0.07);
            g.add(foot);

            const sole = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.05, 0.38), mats.whiteThread);
            sole.position.set(0, -0.335, 0.07);
            g.add(sole);

            return createPart(g, [0.15, 0.36, 0.16], pos.x + sideX * 0.22, Y - 1.42, 2.4);
        };

        this.parts.legLeftUpper = buildUpperLeg(-1);
        this.parts.legRightUpper = buildUpperLeg(1);
        this.parts.legLeftLower = buildLowerLeg(-1);
        this.parts.legRightLower = buildLowerLeg(1);

        // Joints
        const createJoint = (body1, body2, pivot1, pivot2) => {
            const constraint = new CANNON.PointToPointConstraint(
                body1, new CANNON.Vec3(pivot1[0], pivot1[1], 0),
                body2, new CANNON.Vec3(pivot2[0], pivot2[1], 0),
                1e6
            );
            constraint.collideConnected = false;
            world.addConstraint(constraint);
            this.constraints.push(constraint);
            return constraint;
        };

        createJoint(this.parts.body.body, this.parts.head.body, [0, 0.56], [0, -0.44]);
        createJoint(this.parts.body.body, this.parts.armLeftUpper.body, [-0.48, 0.38], [0, 0.25]);
        createJoint(this.parts.body.body, this.parts.armRightUpper.body, [0.48, 0.38], [0, 0.25]);
        createJoint(this.parts.armLeftUpper.body, this.parts.armLeftLower.body, [0, -0.25], [0, 0.24]);
        createJoint(this.parts.armRightUpper.body, this.parts.armRightLower.body, [0, -0.25], [0, 0.24]);

        createJoint(this.parts.body.body, this.parts.legLeftUpper.body, [-0.22, -0.52], [0, 0.30]);
        createJoint(this.parts.body.body, this.parts.legRightUpper.body, [0.22, -0.52], [0, 0.30]);
        createJoint(this.parts.legLeftUpper.body, this.parts.legLeftLower.body, [0, -0.30], [0, 0.30]);
        createJoint(this.parts.legRightUpper.body, this.parts.legRightLower.body, [0, -0.30], [0, 0.30]);

        // Initial resting pose
        this.parts.armRightUpper.body.quaternion.setFromAxisAngle(new CANNON.Vec3(0, 0, 1), 0.18);
        this.parts.armLeftUpper.body.quaternion.setFromAxisAngle(new CANNON.Vec3(0, 0, 1), -0.18);
        this.parts.armRightLower.body.quaternion.setFromAxisAngle(new CANNON.Vec3(0, 0, 1), 0.34);
        this.parts.armLeftLower.body.quaternion.setFromAxisAngle(new CANNON.Vec3(0, 0, 1), -0.34);

        ragdolls.push(this);
        window.character = this;

        // Attach wall/floor slam hurt listeners on main body parts
        ['head', 'body', 'armLeftLower', 'armRightLower', 'legLeftLower', 'legRightLower'].forEach(k => {
            const part = this.parts[k];
            if (!part) return;
            part.body.addEventListener('collide', (ev) => {
                if (!ev.body || ev.body.collisionFilterGroup !== 1) return;
                const impact = Math.abs(ev.contact.getImpactVelocityAlongNormal());
                if (impact > 7.5 && window.hurtBuddy) {
                    const intensity = Math.min(1.6, (impact - 6.0) / 10.0);
                    window.hurtBuddy(part, part.body.position, intensity, { jump: false });
                }
            });
        });
    }

    update(time, dt) {
        const now = Date.now();
        if (this.hurtOverlays && this.hurtOverlays.length) {
            const isHurt = now < (this.hurtUntil || 0);
            this.hurtOverlays.forEach(o => { o.visible = isHurt; });
        }

        // Periodic passive blood drips when heavily injured
        if (this.damagePoints >= 35 && now >= (this.nextDripAt || 0) && this.parts.body) {
            const ratio = Math.min(1, this.damagePoints / 120);
            const interval = 950 - ratio * 650; // drips faster the more injured he is
            this.nextDripAt = now + interval;

            const partKeys = ['head', 'body', 'armLeftLower', 'armRightLower', 'legLeftLower', 'legRightLower'];
            const pick = this.parts[partKeys[Math.floor(Math.random() * partKeys.length)]] || this.parts.body;
            if (pick?.body) {
                if (!window.globalExplosions) window.globalExplosions = [];
                const drop = new THREE.Mesh(
                    new THREE.BoxGeometry(0.08, 0.12, 0.08),
                    new THREE.MeshBasicMaterial({ color: 0xb91c1c, transparent: true, opacity: 0.9 })
                );
                drop.position.set(
                    pick.body.position.x + (Math.random() - 0.5) * 0.35,
                    pick.body.position.y - 0.15,
                    0.28
                );
                drop.userData.vel = new THREE.Vector3((Math.random() - 0.5) * 1.2, -1.5, 0);
                drop.userData.rot = new THREE.Vector3(0, 0, 0);
                scene.add(drop);
                window.globalExplosions.push({ life: 0, LIFE: 0.65, flash: null, core: null, shockwave: null, particles: [drop] });
            }
        }

        if (this.parts.body) {
            const pos = this.parts.body.body.position;
            if (pos.length() > 160 || isNaN(pos.x) || pos.y < -55) {
                if (window.respawnRagdoll) window.respawnRagdoll();
                return;
            }
        }

        if (this.isLiving && this.parts.body) {
            this.physics.update(dt);
        }

        for (const key in this.parts) {
            const part = this.parts[key];
            part.mesh.position.copy(part.body.position);
            part.mesh.quaternion.copy(part.body.quaternion);
        }
    }
}

function saveRagdollState() {
    if (ragdolls.length === 0) return;
    const doll = ragdolls[0];
    const state = { damagePoints: doll.damagePoints || 0, parts: {} };
    for (const key in doll.parts) {
        const body = doll.parts[key].body;
        state.parts[key] = {
            pos: { x: body.position.x, y: body.position.y, z: body.position.z },
            quat: { x: body.quaternion.x, y: body.quaternion.y, z: body.quaternion.z, w: body.quaternion.w },
            vel: { x: body.velocity.x, y: body.velocity.y, z: body.velocity.z },
            angVel: { x: body.angularVelocity.x, y: body.angularVelocity.y, z: body.angularVelocity.z }
        };
    }
    sessionStorage.setItem('ragdoll_state', JSON.stringify(state));
}

window.addEventListener('beforeunload', saveRagdollState);
window.addEventListener('click', (e) => {
    if (e.target && typeof e.target.closest === 'function' && e.target.closest('a')) {
        saveRagdollState();
    }
});

let animationId = null;
let isInitialized = false;

async function init() {
    if (isInitialized) return;
    isInitialized = true;

    if (animationId) cancelAnimationFrame(animationId);
    ragdolls = [];

    scene = new THREE.Scene();

    camera = new THREE.PerspectiveCamera(45, window.innerWidth / window.innerHeight, 0.1, 1000);
    camera.position.set(0, 0, 40);
    camera.lookAt(0, 0, 0);

    renderer = new THREE.WebGLRenderer({ alpha: true, antialias: true });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(window.innerWidth, window.innerHeight);
    renderer.shadowMap.enabled = false;
    renderer.domElement.id = 'ragdollCanvas';
    renderer.domElement.style.position = 'fixed';
    renderer.domElement.style.top = '0';
    renderer.domElement.style.left = '0';
    renderer.domElement.style.width = '100vw';
    renderer.domElement.style.height = '100vh';
    renderer.domElement.style.zIndex = '2147483647';
    renderer.domElement.style.pointerEvents = 'none';
    renderer.domElement.style.display = 'block';

    document.body.appendChild(renderer.domElement);

    // Warm key light + soft fill + subtle royal purple rim
    const ambientLight = new THREE.AmbientLight(0xeae0f8, 0.72);
    scene.add(ambientLight);

    const keyLight = new THREE.DirectionalLight(0xfff7ed, 0.95);
    keyLight.position.set(10, 18, 18);
    scene.add(keyLight);

    const rimLight = new THREE.DirectionalLight(0xa855f7, 0.55);
    rimLight.position.set(-12, 8, -8);
    scene.add(rimLight);

    world = new CANNON.World();
    world.gravity.set(0, -30, 0);
    world.broadphase = new CANNON.NaiveBroadphase();
    world.solver.iterations = 24;
    world.allowSleep = false;

    createBoundaries();
    updateBounds();
    initMouseInteraction();

    window.lastInteractionTime = Date.now();

    let savedPhysicalState = sessionStorage.getItem('ragdoll_state');
    if (savedPhysicalState) {
        try {
            const state = JSON.parse(savedPhysicalState);
            sessionStorage.removeItem('ragdoll_state');
            if (state.parts && state.parts.body && state.parts.armLeftUpper) {
                const doll = new BuddyRagdoll(state.parts.body.pos);
                for (const key in state.parts) {
                    if (doll.parts[key]) {
                        const b = doll.parts[key].body;
                        const s = state.parts[key];
                        b.position.set(s.pos.x, s.pos.y, s.pos.z);
                        b.quaternion.set(s.quat.x, s.quat.y, s.quat.z, s.quat.w);
                        b.velocity.set(s.vel.x, s.vel.y, s.vel.z);
                        b.angularVelocity.set(s.angVel.x, s.angVel.y, s.angVel.z);
                    }
                }
                if (state.damagePoints) doll.restoreDamage(state.damagePoints);
            } else {
                spawnDefault();
            }
        } catch (e) {
            spawnDefault();
        }
    } else {
        spawnDefault();
    }

    function spawnDefault() {
        const dist = camera.position.z;
        const vFOV = THREE.MathUtils.degToRad(camera.fov);
        const height = 2 * Math.tan(vFOV / 2) * dist;
        const width = height * camera.aspect;
        const spawnX = (width / 2) * 0.45;
        new BuddyRagdoll({ x: spawnX, y: 6, z: 0 });
    }

    window.updateRagdollWalls = updateWalls;
    window.addEventListener('resize', onWindowResize);
    window.addEventListener('mousemove', onMouseMove);
    window.addEventListener('mousedown', onMouseDown);
    window.addEventListener('mouseup', onMouseUp);
    window.addEventListener('mouseleave', onMouseUp);

    window.addEventListener('touchstart', (e) => {
        if (e.touches && e.touches.length > 0) {
            onMouseDown({ clientX: e.touches[0].clientX, clientY: e.touches[0].clientY, target: e.target, button: 0 });
        }
    }, { passive: true });
    window.addEventListener('touchmove', (e) => {
        if (e.touches && e.touches.length > 0) {
            onMouseMove({ clientX: e.touches[0].clientX, clientY: e.touches[0].clientY });
        }
    }, { passive: true });
    window.addEventListener('touchend', onMouseUp);
    window.addEventListener('touchcancel', onMouseUp);

    lastTime = performance.now();
    animate(lastTime);
}

function updateBounds() {
    const dist = camera.position.z;
    const vFOV = THREE.MathUtils.degToRad(camera.fov);
    const h = 2 * Math.tan(vFOV / 2) * dist * 0.95;
    const w = h * camera.aspect;
    tntBounds.bottom = -h / 2;
    tntBounds.top = h / 2;
    tntBounds.left = -w / 2;
    tntBounds.right = w / 2;
}

function createBoundaries() {
    boundaries.forEach(b => world.removeBody(b));
    boundaries = [];

    const dist = camera.position.z;
    const vFOV = THREE.MathUtils.degToRad(camera.fov);
    const fullHeight = 2 * Math.tan(vFOV / 2) * dist;
    const fullWidth = fullHeight * camera.aspect;

    const height = fullHeight * 0.95;
    const width = fullWidth * 0.95;
    const thickness = 200;

    createBoundary(new CANNON.Vec3(0, -height / 2 - thickness / 2, 0), new CANNON.Vec3(width * 2, thickness, 50), 0.75);
    createBoundary(new CANNON.Vec3(0, height / 2 + thickness / 2, 0), new CANNON.Vec3(width * 2, thickness, 50), 0.1);
    createBoundary(new CANNON.Vec3(-width / 2 - thickness / 2, 0, 0), new CANNON.Vec3(thickness, height * 2, 50), 0.1);
    createBoundary(new CANNON.Vec3(width / 2 + thickness / 2, 0, 0), new CANNON.Vec3(thickness, height * 2, 50), 0.1);
    createBoundary(new CANNON.Vec3(0, 0, -25), new CANNON.Vec3(width * 3, height * 3, 40), 0.1);
}

function createBoundary(pos, size, friction) {
    const shape = new CANNON.Box(new CANNON.Vec3(size.x / 2, size.y / 2, size.z / 2));
    const body = new CANNON.Body({
        mass: 0,
        type: CANNON.Body.STATIC,
        material: new CANNON.Material({ friction, restitution: 0.15 }),
        collisionFilterGroup: 1,
        collisionFilterMask: -1
    });
    body.position.copy(pos);
    body.addShape(shape);
    world.addBody(body);
    boundaries.push(body);
}

function updateWalls() {
    walls.forEach(body => world.removeBody(body));
    walls = [];
}

function initMouseInteraction() {
    const shape = new CANNON.Sphere(0.1);
    mouseBody = new CANNON.Body({ mass: 0 });
    mouseBody.type = CANNON.Body.KINEMATIC;
    mouseBody.addShape(shape);
    mouseBody.collisionFilterGroup = 0;
    mouseBody.collisionFilterMask = 0;
    world.addBody(mouseBody);
}

const raycaster = new THREE.Raycaster();
const mouse = new THREE.Vector2();

function isMeshInsideGroup(obj, group) {
    let cur = obj;
    while (cur) {
        if (cur === group) return true;
        cur = cur.parent;
    }
    return false;
}

function onMouseMove(e) {
    if (document.body.classList.contains('ragdoll-disabled')) return;
    mouse.x = (e.clientX / window.innerWidth) * 2 - 1;
    mouse.y = -(e.clientY / window.innerHeight) * 2 + 1;
    window.mouseNormalized = mouse;

    raycaster.setFromCamera(mouse, camera);
    const planeZ = new THREE.Plane(new THREE.Vector3(0, 0, 1), 0);
    const target = new THREE.Vector3();
    raycaster.ray.intersectPlane(planeZ, target);

    if (target) {
        const margin = 0.7;
        const cx = Math.max(tntBounds.left + margin, Math.min(tntBounds.right - margin, target.x));
        const cy = Math.max(tntBounds.bottom + margin, Math.min(tntBounds.top - margin, target.y));

        mouseBody.position.set(cx, cy, 0);
        if (mouseConstraintConnection) {
            mouseConstraintConnection.bodyB.wakeUp();
            window.lastInteractionTime = Date.now();
        }
    }
}

function onMouseDown(e) {
    if (document.body.classList.contains('ragdoll-disabled')) return;
    if (e.button !== undefined && e.button !== 0) return;

    if (e.target && typeof e.target.closest === 'function') {
        if (e.target.closest('a, button, input, textarea, select, label, .settings-container, .ragdoll-control-panel, .logo-dropdown, .game-wrapper, .game-card')) {
            return;
        }
    }

    mouse.x = (e.clientX / window.innerWidth) * 2 - 1;
    mouse.y = -(e.clientY / window.innerHeight) * 2 + 1;

    window.mousePosHistory = [];
    mouseVelocity.x = 0;
    mouseVelocity.y = 0;

    if (mouseConstraintConnection) {
        world.removeConstraint(mouseConstraintConnection);
        mouseConstraintConnection = null;
    }
    if (draggedGrenade) {
        if (draggedGrenade.dragConstraint) world.removeConstraint(draggedGrenade.dragConstraint);
        draggedGrenade.dragConstraint = null;
        draggedGrenade.held = false;
        draggedGrenade.body.wakeUp();
        draggedGrenade = null;
    }

    raycaster.setFromCamera(mouse, camera);
    const intersects = raycaster.intersectObjects(scene.children, true);

    let hitBody = null;
    let hitPart = null;
    let hitPoint = null;

    for (let i = 0; i < intersects.length; i++) {
        const clickedMesh = intersects[i].object;

        // Check weapons first
        let weaponHit = false;
        for (let g = 0; g < grenades.length; g++) {
            const wpn = grenades[g];
            if (isMeshInsideGroup(clickedMesh, wpn.mesh)) {
                weaponHit = true;
                if (!wpn.exploded && wpn.type !== 'rocket') {
                    draggedGrenade = wpn;
                    wpn.held = true;
                    window.lastInteractionTime = Date.now();
                    if (!wpn.dragConstraint) {
                        const hp = intersects[i].point;
                        mouseBody.position.set(hp.x, hp.y, 0);
                        lastMousePos.x = hp.x;
                        lastMousePos.y = hp.y;
                        mouseVelocity.x = 0;
                        mouseVelocity.y = 0;

                        const localPivot = wpn.body.pointToLocalFrame(new CANNON.Vec3(hp.x, hp.y, 0));
                        wpn.dragConstraint = new CANNON.PointToPointConstraint(
                            mouseBody, new CANNON.Vec3(0, 0, 0), wpn.body, localPivot, 260
                        );
                        world.addConstraint(wpn.dragConstraint);
                    }
                }
                break;
            }
        }
        if (weaponHit) return;

        // Check Buddy parts
        for (let r = 0; r < ragdolls.length; r++) {
            const doll = ragdolls[r];
            const parts = Object.values(doll.parts);
            for (let pIdx = 0; pIdx < parts.length; pIdx++) {
                const p = parts[pIdx];
                if (isMeshInsideGroup(clickedMesh, p.mesh)) {
                    hitBody = p.body;
                    hitPart = p;
                    hitPoint = intersects[i].point;
                    break;
                }
            }
            if (hitBody) break;
        }
        if (hitBody) break;
    }

    if (hitBody) {
        window.lastInteractionTime = Date.now();
        window._grabMeta = {
            part: hitPart,
            startTime: Date.now(),
            startX: hitPoint.x,
            startY: hitPoint.y
        };
        if (ragdolls.length > 0 && ragdolls[0].physics) {
            ragdolls[0].physics.isStable = false;
            ragdolls[0].physics.standFactor = 0;
            ragdolls[0].physics.standingTimer = null;
            ragdolls[0].physics.tippedTimer = 0;
        }
        mouseBody.position.set(hitPoint.x, hitPoint.y, 0);
        lastMousePos.x = hitPoint.x;
        lastMousePos.y = hitPoint.y;
        mouseVelocity.x = 0;
        mouseVelocity.y = 0;

        const localPivot = hitBody.pointToLocalFrame(new CANNON.Vec3(hitPoint.x, hitPoint.y, 0));
        mouseConstraintConnection = new CANNON.PointToPointConstraint(
            mouseBody, new CANNON.Vec3(0, 0, 0), hitBody, localPivot, 320
        );
        world.addConstraint(mouseConstraintConnection);
        ragdolls.forEach(d => d.currentState = 'IDLE');
        if (window.MoshkoSounds?.playHitSound) window.MoshkoSounds.playHitSound();
        if (window.MoshkoSounds?.startDragLoop) window.MoshkoSounds.startDragLoop();
    }
}

function onMouseUp() {
    if (mouseConstraintConnection) {
        const releasedBody = mouseConstraintConnection.bodyB;
        world.removeConstraint(mouseConstraintConnection);
        mouseConstraintConnection = null;

        const meta = window._grabMeta;
        window._grabMeta = null;

        // Quick tap/click without dragging acts like a punch/poke: jump Buddy + add scratches & blood!
        if (meta && (Date.now() - meta.startTime < 230) && Math.hypot(mouseVelocity.x, mouseVelocity.y) < 3.5) {
            if (window.hurtBuddy) {
                window.hurtBuddy(meta.part, { x: meta.startX, y: meta.startY }, 0.85, { jump: true });
            }
        } else if (releasedBody) {
            const maxFling = 28;
            releasedBody.velocity.set(
                Math.max(-maxFling, Math.min(maxFling, mouseVelocity.x * 0.85)),
                Math.max(-maxFling, Math.min(maxFling, mouseVelocity.y * 0.85)),
                0
            );
        }

        window.lastInteractionTime = Date.now();
        if (window.MoshkoSounds?.stopDragLoop) window.MoshkoSounds.stopDragLoop();
    }

    if (draggedGrenade) {
        if (draggedGrenade.dragConstraint) {
            world.removeConstraint(draggedGrenade.dragConstraint);
            draggedGrenade.dragConstraint = null;
        }

        const maxThrow = 32;
        let vx = Math.max(-maxThrow, Math.min(maxThrow, mouseVelocity.x));
        let vy = Math.max(-maxThrow, Math.min(maxThrow, mouseVelocity.y));
        const speed = Math.hypot(vx, vy);
        if (speed < 2.5 && draggedGrenade._spawnedFromUI) {
            if (draggedGrenade.type === 'anvil') {
                // Drop heavy anvil straight down above Buddy!
                const buddyX = ragdolls[0]?.parts?.body?.body?.position?.x ?? 0;
                draggedGrenade.body.position.set(buddyX, tntBounds.top - 1.5, 0);
                vx = 0;
                vy = -6;
            } else {
                vx = 8 + (Math.random() - 0.5) * 4;
                vy = 14 + Math.random() * 3;
            }
        }
        draggedGrenade._spawnedFromUI = false;
        draggedGrenade.body.velocity.set(vx, vy, 0);

        draggedGrenade.held = false;
        draggedGrenade.mesh.scale.setScalar(1.0);
        draggedGrenade.body.wakeUp();
        draggedGrenade = null;
        window.lastInteractionTime = Date.now();
        if (window.MoshkoSounds?.stopDragLoop) window.MoshkoSounds.stopDragLoop();
    }
}

function onWindowResize() {
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(window.innerWidth, window.innerHeight);
    createBoundaries();
    updateBounds();
}

function animate(time) {
    animationId = requestAnimationFrame(animate);
    const deltaTime = Math.min((time - lastTime) / 1000 || 1 / 60, 0.1);
    lastTime = time;

    if (document.body.classList.contains('ragdoll-disabled')) {
        return;
    }

    updateBounds();

    if (ragdolls.length === 0) {
        window.respawnRagdoll();
    } else {
        const body = ragdolls[0].parts.body.body;

        if (mouseConstraintConnection && window.MoshkoSounds?.updateDragLoop) {
            const speed = Math.hypot(body.velocity.x, body.velocity.y);
            window.MoshkoSounds.updateDragLoop(speed);
        }

        if (isNaN(body.position.y) || !isFinite(body.position.y)) {
            ragdolls = [];
            window.respawnRagdoll();
        }
        if (body.position.y < -50 || body.position.y > 80 || Math.abs(body.position.x) > 80) {
            body.position.set(0, 5, 0);
            body.velocity.set(0, 0, 0);
        }
    }

    if (!window.mousePosHistory) window.mousePosHistory = [];
    if (mouseBody && deltaTime > 0) {
        window.mousePosHistory.push({ x: mouseBody.position.x, y: mouseBody.position.y, t: time });
        if (window.mousePosHistory.length > 5) window.mousePosHistory.shift();

        const oldest = window.mousePosHistory[0];
        const newest = window.mousePosHistory[window.mousePosHistory.length - 1];
        const dt = (newest.t - oldest.t) / 1000;

        if (dt > 0.01) {
            mouseVelocity.x = (newest.x - oldest.x) / dt;
            mouseVelocity.y = (newest.y - oldest.y) / dt;
        } else {
            mouseVelocity.x = 0;
            mouseVelocity.y = 0;
        }
    }

    world.step(1 / 60, deltaTime, 10);
    ragdolls.forEach(doll => doll.update(time, deltaTime));

    if (window.updateExplosions) window.updateExplosions(deltaTime);

    for (let i = grenades.length - 1; i >= 0; i--) {
        grenades[i].update(deltaTime);
        if (grenades[i].exploded) grenades.splice(i, 1);
    }

    if (renderer.domElement && document.body.lastElementChild !== renderer.domElement) {
        renderer.domElement.style.position = 'fixed';
        renderer.domElement.style.top = '0';
        renderer.domElement.style.left = '0';
        renderer.domElement.style.zIndex = '2147483647';
        renderer.domElement.style.pointerEvents = 'none';
        document.body.appendChild(renderer.domElement);
    }

    renderer.render(scene, camera);
}

function addDamageDecal(doll, hitPart, worldPos, opts = {}) {
    if (!hitPart || !hitPart.mesh || !hitPart.body) return;
    if (!doll.damageMarks) doll.damageMarks = [];

    // Allow up to 45 progressive scars/blood marks to accumulate over time
    while (doll.damageMarks.length >= 45) {
        const old = doll.damageMarks.shift();
        if (old && old.parent) old.parent.remove(old);
    }

    const ratio = opts.ratio ?? Math.min(1, (doll.damagePoints || 0) / 120);
    const wp = worldPos || hitPart.body.position;
    const localVec = hitPart.body.pointToLocalFrame(new CANNON.Vec3(wp.x, wp.y, 0));

    const markGroup = new THREE.Group();
    const isHead = hitPart === doll.parts.head;
    const isBody = hitPart === doll.parts.body;
    const zFace = isHead ? 0.415 : (isBody ? 0.305 : 0.165);
    const maxOffset = isBody ? 0.34 : (isHead ? 0.28 : 0.20);
    const clampedX = Math.max(-maxOffset, Math.min(maxOffset, localVec.x + (Math.random() - 0.5) * 0.12));
    const clampedY = Math.max(-0.36, Math.min(0.36, localVec.y + (Math.random() - 0.5) * 0.12));
    markGroup.position.set(clampedX, clampedY, zFace);

    // Blood splatter / bruise backing grows larger as Buddy gets more hurt
    const splatterRadius = (0.09 + Math.random() * 0.05) * (1 + ratio * 0.75);
    const bruiseMat = new THREE.MeshBasicMaterial({
        color: opts.shock ? 0x9333ea : (Math.random() < 0.6 + ratio * 0.3 ? 0x991b1b : 0x7f1d1d),
        transparent: true,
        opacity: 0.72 + ratio * 0.2
    });
    markGroup.add(new THREE.Mesh(new THREE.CircleGeometry(splatterRadius, 10), bruiseMat));

    // Secondary blood drip streak downward on high damage
    if (ratio > 0.25) {
        const dripLen = 0.08 + ratio * 0.16;
        const drip = new THREE.Mesh(
            new THREE.BoxGeometry(0.028, dripLen, 0.01),
            new THREE.MeshBasicMaterial({ color: opts.shock ? 0xa855f7 : 0xb91c1c, transparent: true, opacity: 0.85 })
        );
        drip.position.set((Math.random() - 0.5) * 0.05, -dripLen * 0.5, 0.004);
        markGroup.add(drip);
    }

    // Claw / impact scratch slashes (2-4 slashes depending on injury level)
    const slashMat = new THREE.MeshBasicMaterial({
        color: opts.shock ? 0xc084fc : 0xdc2626
    });
    const slashAngle = (Math.random() - 0.5) * 1.5;
    const slashCount = ratio > 0.5 ? 4 : 3;
    const halfSpan = (slashCount - 1) / 2;
    for (let s = -halfSpan; s <= halfSpan; s += 1) {
        const slash = new THREE.Mesh(new THREE.BoxGeometry(0.18 + ratio * 0.09, 0.024, 0.012), slashMat);
        slash.position.set(s * 0.02, s * 0.042, 0.008);
        slash.rotation.z = slashAngle;
        markGroup.add(slash);
    }

    // Fluffy plush cotton tuft poking out of severe tears
    if (ratio > 0.4 && Math.random() < 0.45) {
        const tuft = new THREE.Mesh(
            new THREE.SphereGeometry(0.045 + ratio * 0.025, 8, 8),
            new THREE.MeshBasicMaterial({ color: 0xf5ebd6 })
        );
        tuft.position.set((Math.random() - 0.5) * 0.06, (Math.random() - 0.5) * 0.06, 0.018);
        markGroup.add(tuft);
    }

    hitPart.mesh.add(markGroup);
    doll.damageMarks.push(markGroup);
}

window.hurtBuddy = (targetPart, worldPos, intensity = 1.0, options = {}) => {
    if (ragdolls.length === 0) return;
    const doll = ragdolls[0];
    const body = doll.parts.body?.body;
    if (!body) return;

    const now = Date.now();
    if (doll._lastHurtAt && now - doll._lastHurtAt < 110 && !options.force) return;
    doll._lastHurtAt = now;

    // Accumulate progressive damage over time
    doll.damagePoints = (doll.damagePoints || 0) + (6 + intensity * 9);
    const ratio = Math.min(1, doll.damagePoints / 120);
    doll.updateDamageTint();

    // 1. Hurt expression (longer X-eyes as damage climbs)
    doll.hurtUntil = now + 650 + Math.round(ratio * 750);
    if (doll.physics) {
        doll.physics.isStable = false;
        doll.physics.standFactor = 0;
        doll.physics.standingTimer = null;
        doll.physics.tippedTimer = 0;
    }
    window.lastInteractionTime = now;

    // 2. Hit jump / flinch reaction
    if (options.jump !== false) {
        const jumpVy = Math.min(14, 5.5 + intensity * 4.5);
        body.wakeUp();
        body.velocity.y = Math.max(body.velocity.y, jumpVy);
        body.velocity.x += (Math.random() - 0.5) * 6 * intensity;
        body.angularVelocity.z += (Math.random() - 0.5) * 5 * intensity;
        if (targetPart && targetPart.body && targetPart.body !== body) {
            targetPart.body.wakeUp();
            targetPart.body.velocity.y += jumpVy * 0.7;
        }
    }

    // 3. Add primary wound mark + extra splatter marks as he gets more hurt
    const hitPart = targetPart || doll.parts.body;
    addDamageDecal(doll, hitPart, worldPos, { shock: options.shock, ratio });
    if (ratio > 0.35) {
        const extraCount = ratio > 0.75 ? 2 : 1;
        const allParts = Object.values(doll.parts);
        for (let e = 0; e < extraCount; e++) {
            const extraPart = allParts[Math.floor(Math.random() * allParts.length)];
            addDamageDecal(doll, extraPart, extraPart?.body?.position, { shock: options.shock, ratio });
        }
    }

    // 4. Spawn escalating crimson blood droplets + plush tan cotton stuffing puffs
    const sx = worldPos ? worldPos.x : body.position.x;
    const sy = worldPos ? worldPos.y : body.position.y;
    if (!window.globalExplosions) window.globalExplosions = [];

    const count = Math.min(28, Math.round(7 + intensity * 7 + ratio * 12));
    const expData = { life: 0, LIFE: 0.78, flash: null, core: null, shockwave: null, particles: [] };

    for (let i = 0; i < count; i++) {
        const isStuffing = i % (ratio > 0.5 ? 4 : 3) === 0;
        const isStar = i % 6 === 0;
        const color = isStuffing ? 0xf5ebd6 : (isStar ? 0xfbbf24 : (i % 2 === 0 ? 0xdc2626 : 0x991b1b));
        const sz = (isStuffing ? 0.16 : 0.11) * (1 + ratio * 0.35);
        const p = new THREE.Mesh(
            new THREE.BoxGeometry(sz, sz, 0.10),
            new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.95 })
        );
        p.position.set(sx + (Math.random() - 0.5) * 0.35, sy + (Math.random() - 0.5) * 0.35, 0.25);
        const ang = Math.random() * Math.PI * 2;
        const spd = (3.5 + Math.random() * 8.5) * Math.max(0.75, intensity);
        p.userData.vel = new THREE.Vector3(Math.cos(ang) * spd, 2.5 + Math.abs(Math.sin(ang)) * spd, 0);
        p.userData.rot = new THREE.Vector3((Math.random() - 0.5) * 8, (Math.random() - 0.5) * 8, (Math.random() - 0.5) * 8);
        scene.add(p);
        expData.particles.push(p);
    }
    window.globalExplosions.push(expData);

    if (window.MoshkoSounds?.playHitSound) window.MoshkoSounds.playHitSound();
};

window.respawnRagdoll = () => {
    const dist = camera.position.z;
    const vFOV = THREE.MathUtils.degToRad(camera.fov);
    const height = 2 * Math.tan(vFOV / 2) * dist;
    const width = height * camera.aspect;
    const spawnX = (width / 2) * 0.45;

    if (ragdolls.length > 0) {
        ragdolls.forEach(doll => {
            Object.values(doll.parts).forEach(p => {
                if (p.mesh) scene.remove(p.mesh);
                if (p.body) world.removeBody(p.body);
            });
            if (doll.constraints) {
                doll.constraints.forEach(c => world.removeConstraint(c));
            }
        });
        ragdolls = [];
    }

    new BuddyRagdoll({ x: spawnX, y: 6, z: 0 });
};

window.resetRagdoll = () => {
    sessionStorage.removeItem('ragdoll_state');
    window.respawnRagdoll();
    if (window.MoshkoSounds?.playResetSound) {
        window.MoshkoSounds.playResetSound();
    }
};

window.addEventListener('page-load', () => {
    isInitialized = true;
    updateWalls();
});

if (document.readyState === 'complete' || document.readyState === 'interactive') {
    setTimeout(init, 1);
} else {
    document.addEventListener('DOMContentLoaded', init);
}
