/*
    ragdoll_physics.js - PHYSICALLY STABLE 3D RAGDOLL ENGINE
    Features:
    - Inertia-normalized PD controllers (guaranteed stable at 60Hz, zero sky-launching)
    - Active leg-spring floor support so Buddy stands reliably on his own
    - Smooth recovery hop when knocked flat, plus breathing & waving when settled
*/

class RagdollPhysics {
    constructor(ragdoll) {
        this.ragdoll = ragdoll;
        this.wavePhase = 'IDLE';
        this.waveCount = 0;
        this.waveTimer = 0;
        this.lastWaveCompleteTime = 0;

        this.isStable = false;
        this.stableStartTime = 0;
        this.standingTimer = null;
        this.tippedTimer = 0;
        this.recoveringUntil = 0;
        this.standFactor = 0;
        this.groundY = -16;
    }

    static getZRot(q) {
        let a = 2 * Math.atan2(q.z, q.w);
        while (a > Math.PI) a -= Math.PI * 2;
        while (a < -Math.PI) a += Math.PI * 2;
        return a;
    }

    static getPartInertia(body) {
        if (body._cachedInertiaZ) return body._cachedInertiaZ;
        const s = body.shapes[0];
        let I = 0.25;
        if (s instanceof CANNON.Sphere) {
            I = 0.4 * body.mass * s.radius * s.radius;
        } else if (s instanceof CANNON.Box) {
            const hx = s.halfExtents.x;
            const hy = s.halfExtents.y;
            I = (body.mass / 3) * (hx * hx + hy * hy);
        }
        body._cachedInertiaZ = Math.max(0.02, I);
        return body._cachedInertiaZ;
    }

    update(dt) {
        if (!this.ragdoll || !this.ragdoll.parts.body) return;

        const ragdoll = this.ragdoll;
        const body = ragdoll.parts.body.body;
        const p = ragdoll.parts;

        // 1. ENFORCE 2D PLANE + SAFE VELOCITY CAPS
        Object.values(p).forEach(partObj => {
            const part = partObj?.body;
            if (!part) return;
            part.position.z = 0;
            part.velocity.z = 0;
            part.angularVelocity.x = 0;
            part.angularVelocity.y = 0;

            part.velocity.x = Math.max(-36, Math.min(36, part.velocity.x));
            part.velocity.y = Math.max(-36, Math.min(36, part.velocity.y));
            part.angularVelocity.z = Math.max(-14, Math.min(14, part.angularVelocity.z));

            const zRot = RagdollPhysics.getZRot(part.quaternion);
            part.quaternion.setFromAxisAngle(new CANNON.Vec3(0, 0, 1), zRot);
        });

        // 2. INERTIA-SCALED DAMPED JOINT LIMITS
        const constrainAngleRelative = (part, refBody, min, max, omega = 14) => {
            if (!part || !refBody) return;
            const refRot = RagdollPhysics.getZRot(refBody.quaternion);
            const current = RagdollPhysics.getZRot(part.body.quaternion);
            let relative = current - refRot;
            while (relative > Math.PI) relative -= Math.PI * 2;
            while (relative < -Math.PI) relative += Math.PI * 2;

            let err = 0;
            if (relative < min) {
                err = min - relative;
                if (part.body.angularVelocity.z < refBody.angularVelocity.z) {
                    part.body.angularVelocity.z *= 0.6;
                }
            } else if (relative > max) {
                err = max - relative;
                if (part.body.angularVelocity.z > refBody.angularVelocity.z) {
                    part.body.angularVelocity.z *= 0.6;
                }
            }

            if (err !== 0) {
                const I = RagdollPhysics.getPartInertia(part.body);
                const kP = I * omega * omega;
                const kD = 2 * 0.88 * I * omega;
                const relOmega = part.body.angularVelocity.z - refBody.angularVelocity.z;
                part.body.torque.z += (err * kP) - (relOmega * kD);
            }
        };

        constrainAngleRelative(p.head, body, -0.45, 0.45, 16);
        constrainAngleRelative(p.armRightUpper, body, -0.35, 2.85, 14);
        constrainAngleRelative(p.armLeftUpper, body, -2.85, 0.35, 14);
        constrainAngleRelative(p.armRightLower, p.armRightUpper?.body, -0.15, 2.2, 14);
        constrainAngleRelative(p.armLeftLower, p.armLeftUpper?.body, -2.2, 0.15, 14);

        constrainAngleRelative(p.legLeftUpper, body, -1.05, 0.95, 15);
        constrainAngleRelative(p.legRightUpper, body, -0.95, 1.05, 15);
        constrainAngleRelative(p.legLeftLower, p.legLeftUpper?.body, -0.75, 0.75, 15);
        constrainAngleRelative(p.legRightLower, p.legRightUpper?.body, -0.75, 0.75, 15);

        // 3. SOCKET ANTI-DISLOCATION GUARD
        const snapSocket = (parentBody, childPart, pOff, cOff) => {
            if (!parentBody || !childPart) return;
            const rP = parentBody.quaternion.vmult(new CANNON.Vec3(pOff[0], pOff[1], 0));
            const socket = parentBody.position.vadd(rP);
            const rC = childPart.body.quaternion.vmult(new CANNON.Vec3(cOff[0], cOff[1], 0));
            const cPos = childPart.body.position.vadd(rC);
            if (socket.vsub(cPos).length() > 0.35) {
                childPart.body.position.copy(socket.vsub(rC));
                childPart.body.velocity.copy(parentBody.velocity);
            }
        };

        snapSocket(body, p.head, [0, 0.56], [0, -0.44]);
        snapSocket(body, p.armLeftUpper, [-0.48, 0.38], [0, 0.25]);
        snapSocket(body, p.armRightUpper, [0.48, 0.38], [0, 0.25]);
        snapSocket(p.armLeftUpper?.body, p.armLeftLower, [0, -0.25], [0, 0.24]);
        snapSocket(p.armRightUpper?.body, p.armRightLower, [0, -0.25], [0, 0.24]);
        snapSocket(body, p.legLeftUpper, [-0.22, -0.52], [0, 0.30]);
        snapSocket(body, p.legRightUpper, [0.22, -0.52], [0, 0.30]);
        snapSocket(p.legLeftUpper?.body, p.legLeftLower, [0, -0.30], [0, 0.30]);
        snapSocket(p.legRightUpper?.body, p.legRightLower, [0, -0.30], [0, 0.30]);

        // Floor height
        if (window.tntBounds) {
            this.groundY = window.tntBounds.bottom;
        } else if (window.boundaries && window.boundaries[0]) {
            this.groundY = window.boundaries[0].position.y + 100;
        }

        // Interaction Check: completely floppy while grabbed or just thrown/hurt
        const now = Date.now();
        const inactiveTime = now - (window.lastInteractionTime || 0);
        const isInteracting = Boolean(window.mouseConstraintConnection) || inactiveTime < 550;

        if (isInteracting) {
            this.isStable = false;
            this.stableStartTime = 0;
            this.standingTimer = null;
            this.tippedTimer = 0;
            this.recoveringUntil = 0;
            this.standFactor = 0;
            this.homePosition = null;
            this.homeQuaternion = null;
            this.wavePhase = 'IDLE';
            ragdoll.currentState = 'IDLE';
            return;
        }

        // --- STABLE STANDING / WAVING STATE ---
        if (this.isStable) {
            const timeStable = now - this.stableStartTime;
            if (timeStable > 1600 && ragdoll.currentState !== 'WAVE') {
                const sinceLastWave = now - this.lastWaveCompleteTime;
                if (this.lastWaveCompleteTime === 0 || sinceLastWave > 5000) {
                    if (window.MoshkoSounds?.playWaveSound) {
                        window.MoshkoSounds.playWaveSound();
                    }
                    ragdoll.currentState = 'WAVE';
                    this.wavePhase = 'RAISING';
                    this.waveCount = 0;
                    this.waveTimer = 0;
                }
            }

            if (ragdoll.currentState === 'WAVE') {
                this.poseWave(dt);
            } else {
                this.poseStatue();
            }
            return;
        }

        // --- STANDING & RECOVERY STATE ---
        const vel = body.velocity.length();
        const bodyRot = RagdollPhysics.getZRot(body.quaternion);
        const standingBodyY = this.groundY + 1.80;
        const nearFloor = body.position.y <= this.groundY + 2.65;
        const isUpright = Math.abs(bodyRot) < 0.42;
        const isRecovering = now < this.recoveringUntil;

        // Recovery hop when knocked down on the floor
        if (nearFloor && !isUpright && vel < 3.5 && !isRecovering) {
            this.tippedTimer = (this.tippedTimer || 0) + dt;
            if (this.tippedTimer > 0.75) {
                this.tippedTimer = 0;
                this.recoveringUntil = now + 900; // Keep active uprighting ON during the hop!
                body.wakeUp();
                body.velocity.y = 10.2;
                body.angularVelocity.z = -Math.sign(bodyRot || 1) * 4.5;
            }
        } else if (isUpright) {
            this.tippedTimer = 0;
        }

        if ((nearFloor || isRecovering) && isUpright && vel < 6.0) {
            this.standFactor = Math.min(1, (this.standFactor || 0) + dt * 1.5);
        } else if (isRecovering) {
            this.standFactor = Math.max(this.standFactor || 0, 0.75);
        } else if (!nearFloor) {
            this.standFactor = Math.max(0, (this.standFactor || 0) - dt * 1.2);
        }

        // Apply active uprighting & leg stiffness when near floor OR recovering from a fall
        if (nearFloor || isRecovering) {
            const strength = isRecovering ? Math.max(0.85, this.standFactor) : Math.max(0.55, this.standFactor);
            this.applyActivePose(strength);

            // Upward-only leg support spring when upright & near floor (stops knees buckling, NEVER lifts above standingBodyY!)
            if (isUpright && body.position.y < standingBodyY + 0.12) {
                const heightErr = standingBodyY - body.position.y;
                if (heightErr > -0.05) {
                    const fy = heightErr * 260 - body.velocity.y * 34;
                    body.force.y += Math.max(0, Math.min(body.mass * 42, fy));
                    body.velocity.x *= 0.94;
                }
            }
        }

        // Transition to calm standing pose once settled upright on the floor
        const angVel = Math.abs(body.angularVelocity.z);
        if (nearFloor && vel < 2.2 && angVel < 2.2 && Math.abs(bodyRot) < 0.34 && this.standFactor >= 0.85) {
            if (!this.standingTimer) this.standingTimer = now;
            if (now - this.standingTimer > 260) {
                this.isStable = true;
                this.stableStartTime = now;
                this.homePosition = new CANNON.Vec3(body.position.x, standingBodyY, 0);
                this.homeQuaternion = new CANNON.Quaternion().copy(body.quaternion);
                this.limbStartQuats = {};
                Object.keys(p).forEach(key => {
                    if (p[key]?.body) {
                        this.limbStartQuats[key] = new CANNON.Quaternion().copy(p[key].body.quaternion);
                    }
                });
            }
        } else {
            this.standingTimer = null;
        }
    }

    applyActivePose(standFactor = 0) {
        const p = this.ragdoll.parts;
        const body = p.body.body;

        // Critically damped inertia-scaled frequencies (omega * dt <= 0.22 -> guaranteed stable)
        const omegaBody = 7.5 + 5.5 * standFactor;
        const omegaLimb = 6.0 + 4.5 * standFactor;

        this.applyPDTorque(body, 0, omegaBody, 0.92);

        const breathe = Math.sin(Date.now() / 600) * 0.04;
        const bodyAngle = RagdollPhysics.getZRot(body.quaternion);

        if (p.head) this.applyPDTorque(p.head.body, bodyAngle, omegaLimb, 0.88);
        if (p.armRightUpper) this.applyPDTorque(p.armRightUpper.body, bodyAngle + 0.18 - breathe, omegaLimb, 0.88);
        if (p.armLeftUpper) this.applyPDTorque(p.armLeftUpper.body, bodyAngle - 0.18 + breathe, omegaLimb, 0.88);
        if (p.armRightLower) this.applyPDTorque(p.armRightLower.body, bodyAngle + 0.34 - breathe, omegaLimb * 0.85, 0.88);
        if (p.armLeftLower) this.applyPDTorque(p.armLeftLower.body, bodyAngle - 0.34 + breathe, omegaLimb * 0.85, 0.88);

        if (p.legLeftUpper) this.applyPDTorque(p.legLeftUpper.body, bodyAngle - 0.05, omegaLimb * 1.15, 0.92);
        if (p.legRightUpper) this.applyPDTorque(p.legRightUpper.body, bodyAngle + 0.05, omegaLimb * 1.15, 0.92);
        if (p.legLeftLower) this.applyPDTorque(p.legLeftLower.body, bodyAngle, omegaLimb * 1.15, 0.92);
        if (p.legRightLower) this.applyPDTorque(p.legRightLower.body, bodyAngle, omegaLimb * 1.15, 0.92);
    }

    applyPDTorque(body, target, omega, zeta = 0.88) {
        const current = RagdollPhysics.getZRot(body.quaternion);
        let err = target - current;
        while (err > Math.PI) err -= Math.PI * 2;
        while (err < -Math.PI) err += Math.PI * 2;

        const I = RagdollPhysics.getPartInertia(body);
        const kP = I * omega * omega;
        const kD = 2 * zeta * I * omega;
        body.torque.z += (err * kP) - (body.angularVelocity.z * kD);
    }

    _poseHierarchy(rotMap, blendAlpha) {
        const p = this.ragdoll.parts;
        const body = p.body.body;

        const placeChild = (name, parentBody, pOff, cOff, targetRot) => {
            const part = p[name]?.body;
            if (!part || !parentBody) return;

            const targetQuat = new CANNON.Quaternion();
            targetQuat.setFromAxisAngle(new CANNON.Vec3(0, 0, 1), targetRot);

            if (blendAlpha < 1.0 && this.limbStartQuats && this.limbStartQuats[name]) {
                part.quaternion.copy(this.limbStartQuats[name]);
                part.quaternion.slerp(targetQuat, blendAlpha, part.quaternion);
            } else {
                part.quaternion.copy(targetQuat);
            }

            const rP = parentBody.quaternion.vmult(new CANNON.Vec3(pOff[0], pOff[1], 0));
            const anchor = parentBody.position.vadd(rP);
            const rC = part.quaternion.vmult(new CANNON.Vec3(cOff[0], cOff[1], 0));
            part.position.copy(anchor.vsub(rC));
            part.velocity.set(0, 0, 0);
            part.angularVelocity.set(0, 0, 0);
        };

        placeChild('head', body, [0, 0.56], [0, -0.44], rotMap.head);
        placeChild('armLeftUpper', body, [-0.48, 0.38], [0, 0.25], rotMap.armLeftUpper);
        placeChild('armRightUpper', body, [0.48, 0.38], [0, 0.25], rotMap.armRightUpper);
        placeChild('armLeftLower', p.armLeftUpper?.body, [0, -0.25], [0, 0.24], rotMap.armLeftLower);
        placeChild('armRightLower', p.armRightUpper?.body, [0, -0.25], [0, 0.24], rotMap.armRightLower);
        placeChild('legLeftUpper', body, [-0.22, -0.52], [0, 0.30], rotMap.legLeftUpper);
        placeChild('legRightUpper', body, [0.22, -0.52], [0, 0.30], rotMap.legRightUpper);
        placeChild('legLeftLower', p.legLeftUpper?.body, [0, -0.30], [0, 0.30], rotMap.legLeftLower);
        placeChild('legRightLower', p.legRightUpper?.body, [0, -0.30], [0, 0.30], rotMap.legRightLower);
    }

    poseStatue() {
        const body = this.ragdoll.parts.body.body;
        if (this.homePosition) body.position.copy(this.homePosition);
        body.velocity.set(0, 0, 0);
        body.angularVelocity.set(0, 0, 0);

        const timeStable = Date.now() - this.stableStartTime;
        let blendAlpha = 1.0;

        if (timeStable < 1200 && this.homeQuaternion) {
            const t = timeStable / 1200;
            blendAlpha = -(Math.cos(Math.PI * t) - 1) / 2;
            const targetQ = new CANNON.Quaternion(0, 0, 0, 1);
            body.quaternion.copy(this.homeQuaternion);
            body.quaternion.slerp(targetQ, blendAlpha, body.quaternion);
        } else {
            body.quaternion.set(0, 0, 0, 1);
        }

        const breathe = Math.sin(Date.now() / 600) * 0.04;
        this._poseHierarchy({
            head: 0,
            armLeftUpper: -0.18 + breathe,
            armRightUpper: 0.18 - breathe,
            armLeftLower: -0.34 + breathe * 1.4,
            armRightLower: 0.34 - breathe * 1.4,
            legLeftUpper: -0.05,
            legRightUpper: 0.05,
            legLeftLower: 0,
            legRightLower: 0
        }, blendAlpha);
    }

    poseWave(dt) {
        const rag = this.ragdoll;
        const body = rag.parts.body.body;
        if (!body) return;
        this.waveTimer += dt * 1000;

        if (this.homePosition) body.position.copy(this.homePosition);
        body.velocity.set(0, 0, 0);
        body.angularVelocity.set(0, 0, 0);
        body.quaternion.set(0, 0, 0, 1);

        const UPPER_START = 0.18;
        const UPPER_UP = 2.0;
        const LOWER_START = 0.34;
        const LOWER_HIGH = 2.7;
        const LOWER_LOW = 2.1;

        let armUpperRot = UPPER_UP;
        let armLowerRot = LOWER_HIGH;

        switch (this.wavePhase) {
            case 'RAISING': {
                const pr = Math.min(this.waveTimer / 550, 1);
                const ease = 0.5 - 0.5 * Math.cos(Math.PI * pr);
                armUpperRot = UPPER_START + (UPPER_UP - UPPER_START) * ease;
                armLowerRot = LOWER_START + (LOWER_HIGH - LOWER_START) * ease;
                if (this.waveTimer > 550) { this.wavePhase = 'WAVE_DOWN'; this.waveTimer = 0; }
                break;
            }
            case 'WAVE_DOWN': {
                const pd = Math.min(this.waveTimer / 250, 1);
                armUpperRot = UPPER_UP - 0.12 * pd;
                armLowerRot = LOWER_HIGH - (LOWER_HIGH - LOWER_LOW) * pd;
                if (this.waveTimer > 250) { this.wavePhase = 'WAVE_UP'; this.waveTimer = 0; }
                break;
            }
            case 'WAVE_UP': {
                const pu = Math.min(this.waveTimer / 250, 1);
                armUpperRot = (UPPER_UP - 0.12) + 0.12 * pu;
                armLowerRot = LOWER_LOW + (LOWER_HIGH - LOWER_LOW) * pu;
                if (this.waveTimer > 250) {
                    this.waveCount++;
                    if (this.waveCount >= 5) { this.wavePhase = 'LOWERING'; this.waveTimer = 0; }
                    else { this.wavePhase = 'WAVE_DOWN'; this.waveTimer = 0; }
                }
                break;
            }
            case 'LOWERING': {
                const pl = Math.min(this.waveTimer / 550, 1);
                const ease = 0.5 - 0.5 * Math.cos(Math.PI * pl);
                armUpperRot = UPPER_UP - (UPPER_UP - UPPER_START) * ease;
                armLowerRot = LOWER_HIGH - (LOWER_HIGH - LOWER_START) * ease;
                if (this.waveTimer > 550) {
                    this.wavePhase = 'IDLE';
                    rag.currentState = 'IDLE';
                    this.lastWaveCompleteTime = Date.now();
                }
                break;
            }
        }

        const breathe = Math.sin(Date.now() / 600) * 0.04;
        this._poseHierarchy({
            head: Math.sin(this.waveTimer * 0.004) * 0.06,
            armLeftUpper: -0.18 + breathe,
            armLeftLower: -0.34 + breathe * 1.4,
            armRightUpper: armUpperRot,
            armRightLower: armLowerRot,
            legLeftUpper: -0.05,
            legRightUpper: 0.05,
            legLeftLower: 0,
            legRightLower: 0
        }, 1.0);
    }
}
