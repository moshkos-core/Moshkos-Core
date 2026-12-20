// =============================================================================
// 3D WEAPONS ARSENAL SYSTEM
// Supports 4 interactive 3D weapons:
//   1. 'bomb'   - 3D Iron Bomb with burning fuse & timed explosion
//   2. 'anvil'  - Heavy 3D Metallic Anvil (crushes Buddy with metallic sparks)
//   3. 'shock'  - Violet Arcane Shock Orb (zaps & flings Buddy on impact/timer)
//   4. 'rocket' - Homing Purple-Silver Rocket (streaks toward Buddy & detonates)
// =============================================================================

let weaponPhysMat = null;
function getWeaponMaterial() {
    if (weaponPhysMat) return weaponPhysMat;
    weaponPhysMat = new CANNON.Material({ friction: 0.3, restitution: 0.45 });
    return weaponPhysMat;
}

class WeaponProjectile {
    static getAssets() {
        if (!WeaponProjectile._assets) {
            const fuseCurve = new THREE.QuadraticBezierCurve3(
                new THREE.Vector3(0, 0.68, 0),
                new THREE.Vector3(0.14, 0.98, 0.04),
                new THREE.Vector3(0.36, 1.05, 0.06)
            );
            WeaponProjectile._assets = {
                // Bomb
                bombSphere: new THREE.SphereGeometry(0.60, 22, 18),
                bombBand: new THREE.TorusGeometry(0.60, 0.032, 8, 26),
                bombCollar: new THREE.CylinderGeometry(0.20, 0.24, 0.20, 14),
                bombFuse: new THREE.TubeGeometry(fuseCurve, 12, 0.04, 8, false),
                sparkCore: new THREE.SphereGeometry(0.10, 10, 10),
                sparkHalo: new THREE.SphereGeometry(0.20, 10, 10),

                // Anvil
                anvilBase: new THREE.BoxGeometry(1.30, 0.30, 0.72),
                anvilWaist: new THREE.BoxGeometry(0.68, 0.36, 0.48),
                anvilTop: new THREE.BoxGeometry(1.45, 0.34, 0.74),
                anvilHorn: new THREE.ConeGeometry(0.26, 0.62, 12),

                // Shock Orb
                orbCore: new THREE.SphereGeometry(0.42, 18, 16),
                orbRing: new THREE.TorusGeometry(0.56, 0.038, 8, 24),

                // Rocket
                rocketBody: new THREE.CylinderGeometry(0.22, 0.22, 0.95, 16),
                rocketNose: new THREE.ConeGeometry(0.23, 0.48, 16),
                rocketFin: new THREE.BoxGeometry(0.05, 0.34, 0.32),
                rocketExhaust: new THREE.ConeGeometry(0.18, 0.45, 12),

                // Shared materials (bright brushed silver & visible dark steel so everything reads cleanly on dark BG)
                silverMat: new THREE.MeshStandardMaterial({ color: 0xf1f5f9, metalness: 0.28, roughness: 0.28, emissive: 0x1e293b }),
                ironMat: new THREE.MeshStandardMaterial({ color: 0x475569, metalness: 0.28, roughness: 0.35, emissive: 0x1e1b2e }),
                purpleMetalMat: new THREE.MeshStandardMaterial({ color: 0x9333ea, metalness: 0.32, roughness: 0.3, emissive: 0x3b0764 }),
                fuseMat: new THREE.MeshStandardMaterial({ color: 0xc2b29b, roughness: 0.85 })
            };
        }
        return WeaponProjectile._assets;
    }

    constructor(type, x, y, vx, vy) {
        this.type = type || 'bomb';
        this.exploded = false;
        this.held = false;
        this.fuseTimer = 0;
        this.airTime = 0;
        this._spawnedFromUI = false;
        this._sparkedOnHit = false;
        this.dragConstraint = null;

        const assets = WeaponProjectile.getAssets();
        this.mesh = new THREE.Group();
        this.disposables = [];

        if (this.type === 'bomb') {
            this.RADIUS = 0.60;
            this.FUSE_DURATION = 2.5;
            this.body = new CANNON.Body({
                mass: 6,
                position: new CANNON.Vec3(x, y, 0),
                material: getWeaponMaterial(),
                linearDamping: 0.22,
                angularDamping: 0.35,
                collisionFilterGroup: 1,
                collisionFilterMask: -1
            });
            this.body.addShape(new CANNON.Sphere(this.RADIUS));

            this.shellMat = new THREE.MeshStandardMaterial({
                color: 0x332d48,
                metalness: 0.32,
                roughness: 0.34,
                emissive: new THREE.Color(0x0d0816)
            });
            this.sparkCoreMat = new THREE.MeshBasicMaterial({ color: 0xfff3b0 });
            this.sparkHaloMat = new THREE.MeshBasicMaterial({ color: 0xa855f7, transparent: true, opacity: 0.8 });
            this.disposables.push(this.shellMat, this.sparkCoreMat, this.sparkHaloMat);

            this.mesh.add(new THREE.Mesh(assets.bombSphere, this.shellMat));
            const band = new THREE.Mesh(assets.bombBand, assets.silverMat);
            band.rotation.x = Math.PI / 2;
            this.mesh.add(band);
            const collar = new THREE.Mesh(assets.bombCollar, assets.silverMat);
            collar.position.set(0, 0.56, 0);
            this.mesh.add(collar);
            this.mesh.add(new THREE.Mesh(assets.bombFuse, assets.fuseMat));

            this.sparkCore = new THREE.Mesh(assets.sparkCore, this.sparkCoreMat);
            this.sparkCore.position.set(0.36, 1.05, 0.06);
            this.mesh.add(this.sparkCore);
            this.sparkHalo = new THREE.Mesh(assets.sparkHalo, this.sparkHaloMat);
            this.sparkHalo.position.set(0.36, 1.05, 0.06);
            this.mesh.add(this.sparkHalo);

        } else if (this.type === 'anvil') {
            this.RADIUS = 0.65;
            this.FUSE_DURATION = 4.2;
            this.body = new CANNON.Body({
                mass: 28,
                position: new CANNON.Vec3(x, y, 0),
                material: new CANNON.Material({ friction: 0.55, restitution: 0.12 }),
                linearDamping: 0.12,
                angularDamping: 0.45,
                collisionFilterGroup: 1,
                collisionFilterMask: -1
            });
            this.body.addShape(new CANNON.Box(new CANNON.Vec3(0.74, 0.52, 0.38)));

            this.anvilMat = new THREE.MeshStandardMaterial({
                color: 0xcbd5e1,
                metalness: 0.28,
                roughness: 0.34,
                emissive: 0x262138,
                transparent: true,
                opacity: 1
            });
            this.anvilTrimMat = new THREE.MeshStandardMaterial({
                color: 0xf8fafc,
                metalness: 0.22,
                roughness: 0.25,
                emissive: 0x334155,
                transparent: true,
                opacity: 1
            });
            this.anvilRuneMat = new THREE.MeshBasicMaterial({
                color: 0xc084fc,
                transparent: true,
                opacity: 0.95
            });
            this.disposables.push(this.anvilMat, this.anvilTrimMat, this.anvilRuneMat);

            const base = new THREE.Mesh(assets.anvilBase, this.anvilMat);
            base.position.set(0, -0.36, 0);
            const waist = new THREE.Mesh(assets.anvilWaist, assets.ironMat);
            waist.position.set(0, -0.04, 0);
            const top = new THREE.Mesh(assets.anvilTop, this.anvilTrimMat);
            top.position.set(0.05, 0.28, 0);
            const horn = new THREE.Mesh(assets.anvilHorn, this.anvilTrimMat);
            horn.rotation.z = Math.PI / 2;
            horn.position.set(-0.92, 0.29, 0);
            const runeBar = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.10, 0.52), this.anvilRuneMat);
            runeBar.position.set(0, -0.04, 0);
            this.mesh.add(base, waist, top, horn, runeBar);

            this.body.addEventListener('collide', (ev) => {
                const hitBuddy = ev.body && ev.body.collisionFilterGroup === 2;
                if (hitBuddy && window.hurtBuddy && ragdolls[0]) {
                    const hitPart = Object.values(ragdolls[0].parts).find(pt => pt.body === ev.body) || ragdolls[0].parts.body;
                    window.hurtBuddy(hitPart, ev.body.position, 1.35, { jump: true, force: true });
                }
                if (Math.abs(ev.contact.getImpactVelocityAlongNormal()) > 4 && !this._sparkedOnHit) {
                    this._sparkedOnHit = true;
                    setTimeout(() => { this._sparkedOnHit = false; }, 220);
                    spawnBurst(this.body.position.x, this.body.position.y - 0.3, [0xfbbf24, 0xe2e8f0, 0xc084fc], 8, 8);
                    if (window.MoshkoSounds?.playHitSound) window.MoshkoSounds.playHitSound();
                }
            });

        } else if (this.type === 'shock') {
            this.RADIUS = 0.52;
            this.FUSE_DURATION = 1.65;
            this.body = new CANNON.Body({
                mass: 4,
                position: new CANNON.Vec3(x, y, 0),
                material: new CANNON.Material({ friction: 0.1, restitution: 0.72 }),
                linearDamping: 0.16,
                angularDamping: 0.2,
                collisionFilterGroup: 1,
                collisionFilterMask: -1
            });
            this.body.addShape(new CANNON.Sphere(this.RADIUS));

            this.orbMat = new THREE.MeshBasicMaterial({ color: 0xe9d5ff });
            this.ringMat = new THREE.MeshBasicMaterial({ color: 0xa855f7 });
            this.disposables.push(this.orbMat, this.ringMat);

            this.mesh.add(new THREE.Mesh(assets.orbCore, this.orbMat));
            this.ringA = new THREE.Mesh(assets.orbRing, this.ringMat);
            this.ringB = new THREE.Mesh(assets.orbRing, this.ringMat);
            this.ringB.rotation.x = Math.PI / 2;
            this.mesh.add(this.ringA, this.ringB);

            this.body.addEventListener('collide', (ev) => {
                if (this.exploded || this.held) return;
                if (ev.body && ev.body.collisionFilterGroup === 2) {
                    this.explode();
                }
            });

        } else if (this.type === 'rocket') {
            this.RADIUS = 0.35;
            this.FUSE_DURATION = 4.0;
            this.body = new CANNON.Body({
                mass: 3,
                position: new CANNON.Vec3(x, y, 0),
                material: getWeaponMaterial(),
                linearDamping: 0.02,
                angularDamping: 0.2,
                collisionFilterGroup: 1,
                collisionFilterMask: -1
            });
            this.body.addShape(new CANNON.Sphere(this.RADIUS));

            this.exhaustMat = new THREE.MeshBasicMaterial({ color: 0xfbbf24, transparent: true, opacity: 0.9 });
            this.disposables.push(this.exhaustMat);

            const bodyMesh = new THREE.Mesh(assets.rocketBody, assets.purpleMetalMat);
            bodyMesh.rotation.z = -Math.PI / 2;
            const noseMesh = new THREE.Mesh(assets.rocketNose, assets.silverMat);
            noseMesh.rotation.z = -Math.PI / 2;
            noseMesh.position.set(0.70, 0, 0);
            this.mesh.add(bodyMesh, noseMesh);

            [0, Math.PI / 2, Math.PI, -Math.PI / 2].forEach(ang => {
                const fin = new THREE.Mesh(assets.rocketFin, assets.silverMat);
                fin.position.set(-0.42, Math.cos(ang) * 0.26, Math.sin(ang) * 0.26);
                fin.rotation.x = ang;
                this.mesh.add(fin);
            });

            this.exhaust = new THREE.Mesh(assets.rocketExhaust, this.exhaustMat);
            this.exhaust.rotation.z = Math.PI / 2;
            this.exhaust.position.set(-0.68, 0, 0);
            this.mesh.add(this.exhaust);

            this.body.addEventListener('collide', () => {
                if (!this.exploded && this.airTime > 0.08) {
                    this.explode();
                }
            });
        }

        this.body.allowSleep = false;
        this.body.velocity.set(vx, vy, 0);
        if (this.type === 'bomb' || this.type === 'shock') {
            this.body.angularVelocity.set(0, 0, (Math.random() - 0.5) * 6);
        }
        world.addBody(this.body);

        this.mesh.position.set(x, y, 0);
        scene.add(this.mesh);
    }

    update(dt) {
        if (this.exploded) return;
        const b = this.body;

        b.position.z = 0;
        b.velocity.z = 0;
        b.angularVelocity.x = 0;
        b.angularVelocity.y = 0;

        if (!isFinite(b.position.x) || !isFinite(b.position.y)) {
            b.position.set(0, 4, 0);
            b.velocity.set(0, 0, 0);
        }

        const minX = tntBounds.left + this.RADIUS;
        const maxX = tntBounds.right - this.RADIUS;
        const minY = tntBounds.bottom + this.RADIUS;
        const maxY = tntBounds.top - this.RADIUS;

        if (this.type === 'rocket') {
            this.airTime += dt;
            this.fuseTimer += dt;
            b.wakeUp();

            // Cancel gravity & steer smoothly toward Buddy's torso
            b.force.y += b.mass * 30;
            const targetBody = ragdolls[0]?.parts?.body?.body;
            if (targetBody) {
                const dx = targetBody.position.x - b.position.x;
                const dy = targetBody.position.y - b.position.y;
                const len = Math.max(0.1, Math.hypot(dx, dy));
                const speed = 26;
                const desiredVx = (dx / len) * speed;
                const desiredVy = (dy / len) * speed;
                b.velocity.x += (desiredVx - b.velocity.x) * Math.min(1, dt * 4.5);
                b.velocity.y += (desiredVy - b.velocity.y) * Math.min(1, dt * 4.5);

                if (len < 1.1) {
                    this.explode();
                    return;
                }
            }

            const angle = Math.atan2(b.velocity.y, b.velocity.x);
            b.quaternion.setFromAxisAngle(new CANNON.Vec3(0, 0, 1), angle);

            if (this.exhaust) {
                this.exhaust.scale.set(1, 0.8 + Math.random() * 0.6, 1);
            }
            if (Math.random() < 0.45) {
                spawnBurst(b.position.x - Math.cos(angle) * 0.7, b.position.y - Math.sin(angle) * 0.7, [0xc084fc, 0xfbbf24, 0x94a3b8], 1, 2.5);
            }

            if ((this.airTime > 0.15 && (b.position.x < minX || b.position.x > maxX || b.position.y < minY || b.position.y > maxY)) || this.fuseTimer >= this.FUSE_DURATION) {
                this.explode();
                return;
            }
        } else {
            const zRot = 2 * Math.atan2(b.quaternion.z, b.quaternion.w);
            b.quaternion.setFromAxisAngle(new CANNON.Vec3(0, 0, 1), zRot);

            if (b.position.x < minX) { b.position.x = minX; b.velocity.x = Math.abs(b.velocity.x) * 0.5; }
            if (b.position.x > maxX) { b.position.x = maxX; b.velocity.x = -Math.abs(b.velocity.x) * 0.5; }
            if (b.position.y < minY) { b.position.y = minY; b.velocity.y = Math.max(0, -b.velocity.y * 0.4); }
            if (b.position.y > maxY) { b.position.y = maxY; b.velocity.y = -Math.abs(b.velocity.y) * 0.5; }

            if (this.held) {
                this.fuseTimer = 0;
                this.airTime = 0;
                this.mesh.scale.setScalar(1.08);
            } else {
                this.airTime += dt;
                this.fuseTimer += dt;
                b.wakeUp();

                const progress = Math.min(this.fuseTimer / this.FUSE_DURATION, 1);

                if (this.type === 'bomb') {
                    if (progress > 0.45) {
                        const hz = 4 + progress * progress * 14;
                        const flashOn = Math.sin(Date.now() * 0.001 * hz * Math.PI * 2) > 0;
                        this.shellMat.emissive.setRGB(flashOn ? (0.3 + 0.65 * progress) : 0, flashOn ? 0.2 * progress : 0, flashOn ? (0.35 + 0.65 * progress) : 0);
                        this.mesh.scale.setScalar(flashOn ? 1.0 + 0.14 * progress : 1.0);
                    } else {
                        this.shellMat.emissive.setRGB(0, 0, 0);
                        this.mesh.scale.setScalar(1.0);
                    }
                    const sparkPulse = 0.8 + 0.45 * Math.sin(Date.now() * 0.035);
                    this.sparkCore.scale.setScalar(sparkPulse);
                    this.sparkHalo.scale.setScalar(sparkPulse * 1.35);
                    this.sparkHaloMat.color.setHex(Math.sin(Date.now() * 0.05) > 0 ? 0xf59e0b : 0xc084fc);
                } else if (this.type === 'anvil') {
                    this.mesh.scale.setScalar(1.0);
                    if (progress > 0.78) {
                        const op = Math.max(0, 1 - (progress - 0.78) / 0.22);
                        this.anvilMat.opacity = op;
                        this.anvilTrimMat.opacity = op;
                        this.anvilRuneMat.opacity = op;
                    }
                } else if (this.type === 'shock') {
                    this.ringA.rotation.x += dt * 10;
                    this.ringA.rotation.y += dt * 8;
                    this.ringB.rotation.y -= dt * 11;
                    this.ringB.rotation.z += dt * 7;
                    this.mesh.scale.setScalar(1.0 + 0.12 * Math.sin(Date.now() * 0.03));
                }

                if (this.fuseTimer >= this.FUSE_DURATION) {
                    if (this.type === 'anvil') {
                        this.exploded = true;
                        this.destroy();
                    } else {
                        this.explode();
                    }
                    return;
                }
            }
        }

        this.mesh.position.copy(b.position);
        this.mesh.quaternion.copy(b.quaternion);
    }

    explode() {
        if (this.exploded) return;
        this.exploded = true;

        const ex = this.body ? this.body.position.x : 0;
        const ey = this.body ? this.body.position.y : 0;

        if (this.type === 'shock') {
            spawnShockExplosion(ex, ey);
            if (window.MoshkoSounds?.playExplosionSound) window.MoshkoSounds.playExplosionSound();

            const SHOCK_R = 13;
            const MAX_DV = 22;
            ragdolls.forEach(doll => {
                if (doll.physics) {
                    doll.physics.isStable = false;
                    doll.physics.standFactor = 0;
                    doll.physics.standingTimer = null;
                    doll.physics.tippedTimer = 0;
                }
                Object.values(doll.parts).forEach(part => {
                    const pb = part.body;
                    const dx = pb.position.x - ex;
                    const dy = pb.position.y - ey;
                    const dist = Math.hypot(dx, dy);
                    if (dist < SHOCK_R) {
                        const inv = 1 / Math.max(dist, 0.45);
                        const falloff = Math.pow(1 - dist / SHOCK_R, 1.15);
                        const dv = falloff * MAX_DV;
                        pb.velocity.x = Math.max(-32, Math.min(32, pb.velocity.x + dx * inv * dv + (Math.random() - 0.5) * 10));
                        pb.velocity.y = Math.max(-32, Math.min(32, pb.velocity.y + dy * inv * dv + 6.5 * falloff));
                        pb.angularVelocity.z = Math.max(-16, Math.min(16, (Math.random() - 0.5) * 24));
                        pb.wakeUp();
                    }
                });
                if (window.hurtBuddy && doll.parts.body) {
                    const bodyDist = Math.hypot(doll.parts.body.body.position.x - ex, doll.parts.body.body.position.y - ey);
                    if (bodyDist < SHOCK_R) {
                        window.hurtBuddy(doll.parts.body, doll.parts.body.body.position, 1.25, { jump: true, shock: true, force: true });
                    }
                }
                window.lastInteractionTime = Date.now();
            });
        } else {
            spawnFieryExplosion(ex, ey, this.type === 'rocket' ? 1.2 : 1.0);
            if (window.MoshkoSounds?.playExplosionSound) window.MoshkoSounds.playExplosionSound();

            const BLAST_R = this.type === 'rocket' ? 15 : 13.5;
            const MAX_DV = this.type === 'rocket' ? 27 : 24;
            ragdolls.forEach(doll => {
                if (doll.physics) {
                    doll.physics.isStable = false;
                    doll.physics.standFactor = 0;
                    doll.physics.standingTimer = null;
                    doll.physics.tippedTimer = 0;
                }
                let closestPart = null;
                let closestDist = Infinity;
                Object.values(doll.parts).forEach(part => {
                    const pb = part.body;
                    const dx = pb.position.x - ex;
                    const dy = pb.position.y - ey;
                    const dist = Math.hypot(dx, dy);
                    if (dist < closestDist) {
                        closestDist = dist;
                        closestPart = part;
                    }
                    if (dist < BLAST_R) {
                        const inv = 1 / Math.max(dist, 0.45);
                        const falloff = Math.pow(1 - dist / BLAST_R, 1.25);
                        const dv = falloff * MAX_DV;
                        pb.velocity.x = Math.max(-34, Math.min(34, pb.velocity.x + dx * inv * dv));
                        pb.velocity.y = Math.max(-34, Math.min(34, pb.velocity.y + dy * inv * dv + 7.5 * falloff));
                        pb.angularVelocity.z = Math.max(-16, Math.min(16, pb.angularVelocity.z + (Math.random() - 0.5) * 14 * falloff));
                        pb.wakeUp();
                    }
                });
                if (window.hurtBuddy && closestPart && closestDist < BLAST_R) {
                    window.hurtBuddy(closestPart, closestPart.body.position, 1.5, { jump: false, force: true });
                }
                window.lastInteractionTime = Date.now();
            });
        }

        this.destroy();
    }

    destroy() {
        if (this.dragConstraint) { world.removeConstraint(this.dragConstraint); this.dragConstraint = null; }
        if (this.body) { world.removeBody(this.body); this.body = null; }
        if (this.mesh) {
            scene.remove(this.mesh);
            this.disposables.forEach(d => d?.dispose());
            this.disposables = [];
            this.mesh = null;
        }
    }

    static getFlashGeo() { if (!this._fG) this._fG = new THREE.SphereGeometry(0.9, 10, 10); return this._fG; }
    static getCoreGeo()  { if (!this._cG) this._cG = new THREE.SphereGeometry(0.55, 10, 10); return this._cG; }
    static getShockGeo() { if (!this._sG) this._sG = new THREE.RingGeometry(0.7, 1.0, 24); return this._sG; }
    static getPartGeo()  { if (!this._pG) this._pG = new THREE.BoxGeometry(1, 1, 1); return this._pG; }
}

// Legacy alias
var Grenade = WeaponProjectile;

function spawnBurst(x, y, colors, count = 10, speedBase = 10) {
    if (!window.globalExplosions) window.globalExplosions = [];
    const expData = { life: 0, LIFE: 0.55, flash: null, core: null, shockwave: null, particles: [] };
    for (let i = 0; i < count; i++) {
        const p = new THREE.Mesh(
            WeaponProjectile.getPartGeo(),
            new THREE.MeshBasicMaterial({ color: colors[i % colors.length], transparent: true, opacity: 0.9 })
        );
        p.scale.setScalar(0.12 + Math.random() * 0.14);
        p.position.set(x, y, 0);
        const angle = Math.random() * Math.PI * 2;
        const spd = speedBase * (0.4 + Math.random() * 0.9);
        p.userData.vel = new THREE.Vector3(Math.cos(angle) * spd, 2 + Math.sin(angle) * spd, 0);
        p.userData.rot = new THREE.Vector3((Math.random() - 0.5) * 6, (Math.random() - 0.5) * 6, (Math.random() - 0.5) * 6);
        scene.add(p);
        expData.particles.push(p);
    }
    window.globalExplosions.push(expData);
}

function spawnFieryExplosion(ex, ey, scale = 1.0) {
    const flash = new THREE.Mesh(WeaponProjectile.getFlashGeo(), new THREE.MeshBasicMaterial({ color: 0xfef08a, transparent: true, opacity: 0.95 }));
    const core = new THREE.Mesh(WeaponProjectile.getCoreGeo(), new THREE.MeshBasicMaterial({ color: 0xc084fc, transparent: true, opacity: 0.95 }));
    const shockwave = new THREE.Mesh(WeaponProjectile.getShockGeo(), new THREE.MeshBasicMaterial({ color: 0xa855f7, transparent: true, opacity: 0.85, side: THREE.DoubleSide }));
    flash.position.set(ex, ey, 0.2);
    core.position.set(ex, ey, 0.2);
    shockwave.position.set(ex, ey, 0.1);
    scene.add(flash, core, shockwave);

    const expData = { life: 0, LIFE: 0.85, scale, flash, core, shockwave, particles: [] };
    const COLORS = [0xf59e0b, 0xef4444, 0xa855f7, 0xc084fc, 0x475569, 0xfbbf24];
    for (let i = 0; i < 16; i++) {
        const p = new THREE.Mesh(WeaponProjectile.getPartGeo(), new THREE.MeshBasicMaterial({ color: COLORS[i % COLORS.length], transparent: true, opacity: 0.95 }));
        p.scale.setScalar((0.16 + Math.random() * 0.20) * scale);
        p.position.set(ex, ey, 0);
        const angle = Math.random() * Math.PI * 2;
        const spd = (5 + Math.random() * 14) * scale;
        p.userData.vel = new THREE.Vector3(Math.cos(angle) * spd, 3 + Math.sin(angle) * spd, 0);
        p.userData.rot = new THREE.Vector3((Math.random() - 0.5) * 6, (Math.random() - 0.5) * 6, (Math.random() - 0.5) * 6);
        scene.add(p);
        expData.particles.push(p);
    }
    if (!window.globalExplosions) window.globalExplosions = [];
    window.globalExplosions.push(expData);
}

function spawnShockExplosion(ex, ey) {
    const flash = new THREE.Mesh(WeaponProjectile.getFlashGeo(), new THREE.MeshBasicMaterial({ color: 0xe9d5ff, transparent: true, opacity: 0.95 }));
    const core = new THREE.Mesh(WeaponProjectile.getCoreGeo(), new THREE.MeshBasicMaterial({ color: 0x9333ea, transparent: true, opacity: 0.95 }));
    const shockwave = new THREE.Mesh(WeaponProjectile.getShockGeo(), new THREE.MeshBasicMaterial({ color: 0xc084fc, transparent: true, opacity: 0.9, side: THREE.DoubleSide }));
    flash.position.set(ex, ey, 0.2);
    core.position.set(ex, ey, 0.2);
    shockwave.position.set(ex, ey, 0.1);
    scene.add(flash, core, shockwave);

    const expData = { life: 0, LIFE: 0.7, scale: 1.1, flash, core, shockwave, particles: [] };
    const COLORS = [0xf8fafc, 0xc084fc, 0xa855f7, 0x7e22ce];
    for (let i = 0; i < 18; i++) {
        const p = new THREE.Mesh(WeaponProjectile.getPartGeo(), new THREE.MeshBasicMaterial({ color: COLORS[i % COLORS.length], transparent: true, opacity: 0.95 }));
        p.scale.set(0.08, 0.55, 0.08);
        p.position.set(ex, ey, 0);
        const angle = (i / 18) * Math.PI * 2 + (Math.random() - 0.5) * 0.3;
        const spd = 8 + Math.random() * 14;
        p.userData.vel = new THREE.Vector3(Math.cos(angle) * spd, Math.sin(angle) * spd, 0);
        p.userData.rot = new THREE.Vector3(0, 0, angle);
        scene.add(p);
        expData.particles.push(p);
    }
    if (!window.globalExplosions) window.globalExplosions = [];
    window.globalExplosions.push(expData);
}

window.updateExplosions = (dt) => {
    if (!window.globalExplosions) return;
    for (let i = window.globalExplosions.length - 1; i >= 0; i--) {
        const e = window.globalExplosions[i];
        e.life += dt;
        const progress = e.life / e.LIFE;
        const ft = Math.min(e.life / 0.22, 1);
        const sc = e.scale || 1;

        if (e.flash) {
            e.flash.scale.setScalar((1 + ft * 7.2) * sc);
            e.flash.material.opacity = Math.max(0, 1 - ft);
        }
        if (e.core) {
            e.core.scale.setScalar(Math.max(0, (1 + ft * 4.2) * sc));
            e.core.material.opacity = Math.max(0, 1 - e.life * 3.5);
        }
        if (e.shockwave) {
            e.shockwave.scale.setScalar((1 + progress * 9.5) * sc);
            e.shockwave.material.opacity = Math.max(0, 0.85 * (1 - progress * 1.35));
        }

        e.particles.forEach(p => {
            p.position.addScaledVector(p.userData.vel, dt);
            p.userData.vel.y -= 15 * dt;
            p.userData.vel.multiplyScalar(1 - 1.2 * dt);
            p.rotation.x += p.userData.rot.x * dt;
            p.rotation.y += p.userData.rot.y * dt;
            p.rotation.z += p.userData.rot.z * dt;
            p.material.opacity = Math.max(0, 0.95 * (1 - progress * 1.15));
        });

        if (e.life >= e.LIFE) {
            if (e.flash) { scene.remove(e.flash); e.flash.material.dispose(); }
            if (e.core) { scene.remove(e.core); e.core.material.dispose(); }
            if (e.shockwave) { scene.remove(e.shockwave); e.shockwave.material.dispose(); }
            e.particles.forEach(p => { scene.remove(p); p.material.dispose(); });
            window.globalExplosions.splice(i, 1);
        }
    }
};

function enforceWeaponCap() {
    while (grenades.length >= 8) {
        const oldest = grenades.shift();
        if (oldest) {
            if (oldest.type === 'anvil') { oldest.exploded = true; oldest.destroy(); }
            else oldest.explode();
        }
    }
}

window.spawnWeapon = (type = 'bomb') => {
    if (document.body.classList.contains('ragdoll-disabled')) return null;
    enforceWeaponCap();

    const buddyPos = ragdolls[0]?.parts?.body?.body?.position || { x: 0, y: 0 };

    if (type === 'rocket') {
        const fromLeft = buddyPos.x >= 0;
        const rx = fromLeft ? tntBounds.left + 1.5 : tntBounds.right - 1.5;
        const ry = Math.max(tntBounds.bottom + 3, Math.min(tntBounds.top - 3, buddyPos.y + (Math.random() - 0.5) * 4));
        const r = new WeaponProjectile('rocket', rx, ry, fromLeft ? 22 : -22, 0);
        grenades.push(r);
        if (window.MoshkoSounds?.playUISound) window.MoshkoSounds.playUISound('throw');
        return r;
    }

    if (type === 'anvil') {
        const ax = Math.max(tntBounds.left + 2, Math.min(tntBounds.right - 2, buddyPos.x));
        const ay = tntBounds.top - 1.5;
        const a = new WeaponProjectile('anvil', ax, ay, 0, -6);
        grenades.push(a);
        if (window.MoshkoSounds?.playUISound) window.MoshkoSounds.playUISound('throw');
        return a;
    }

    const x = buddyPos.x + (Math.random() > 0.5 ? 2.5 : -2.5);
    const y = Math.min(tntBounds.top - 2, buddyPos.y + 4.0);
    const w = new WeaponProjectile(type, x, y, (Math.random() - 0.5) * 10, 8 + Math.random() * 4);
    grenades.push(w);
    if (window.MoshkoSounds?.playUISound) window.MoshkoSounds.playUISound('throw');
    return w;
};

window.throwGrenade = () => window.spawnWeapon('bomb');

window.spawnAndDragWeapon = (type, e) => {
    if (document.body.classList.contains('ragdoll-disabled')) return;
    if (e && e.preventDefault) e.preventDefault();
    if (e && e.stopPropagation) e.stopPropagation();

    if (type === 'rocket') {
        return window.spawnWeapon('rocket');
    }

    if (mouseConstraintConnection) {
        world.removeConstraint(mouseConstraintConnection);
        mouseConstraintConnection = null;
    }
    if (draggedGrenade) {
        if (draggedGrenade.dragConstraint) {
            world.removeConstraint(draggedGrenade.dragConstraint);
            draggedGrenade.dragConstraint = null;
        }
        draggedGrenade.held = false;
        draggedGrenade.body.wakeUp();
        draggedGrenade = null;
    }

    if (!e || (e.clientX === undefined && !(e.touches && e.touches.length > 0))) {
        return window.spawnWeapon(type);
    }

    const clientX = e.clientX !== undefined ? e.clientX : e.touches[0].clientX;
    const clientY = e.clientY !== undefined ? e.clientY : e.touches[0].clientY;

    const mousePos = new THREE.Vector2();
    mousePos.x = (clientX / window.innerWidth) * 2 - 1;
    mousePos.y = -(clientY / window.innerHeight) * 2 + 1;
    window.mouseNormalized = mousePos;

    raycaster.setFromCamera(mousePos, camera);
    const planeZ = new THREE.Plane(new THREE.Vector3(0, 0, 1), 0);
    const target = new THREE.Vector3();
    raycaster.ray.intersectPlane(planeZ, target);

    const margin = 1.0;
    const xRaw = target ? target.x : 0;
    const yRaw = target ? target.y : 5;
    const clampedX = Math.max(tntBounds.left + margin, Math.min(tntBounds.right - margin, xRaw)) + (Math.random() - 0.5) * 0.08;
    const clampedY = Math.max(tntBounds.bottom + margin, Math.min(tntBounds.top - margin, yRaw)) + (Math.random() - 0.5) * 0.08;

    enforceWeaponCap();

    const w = new WeaponProjectile(type, clampedX, clampedY, 0, 0);
    w._spawnedFromUI = true;
    grenades.push(w);

    mouseBody.position.set(clampedX, clampedY, 0);
    window.mousePosHistory = [];
    lastMousePos.x = clampedX;
    lastMousePos.y = clampedY;
    mouseVelocity.x = 0;
    mouseVelocity.y = 0;

    w.held = true;
    draggedGrenade = w;
    window.lastInteractionTime = Date.now();

    w.dragConstraint = new CANNON.PointToPointConstraint(
        mouseBody, new CANNON.Vec3(0, 0, 0), w.body, new CANNON.Vec3(0, 0.2, 0), 280
    );
    world.addConstraint(w.dragConstraint);

    if (window.MoshkoSounds?.startDragLoop) window.MoshkoSounds.startDragLoop();
};

window.spawnAndDragGrenade = (e) => window.spawnAndDragWeapon('bomb', e);
