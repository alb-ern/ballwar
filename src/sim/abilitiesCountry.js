function aimAngleToEnemy(sim, ball, spread = 0) {
  const enemy = sim.getClosestEnemy(ball);
  const base = enemy
    ? Math.atan2(enemy.y - ball.y, enemy.x - ball.x)
    : Math.atan2(ball.vy, ball.vx);
  return base + (sim.rng() - 0.5) * 2 * spread;
}

function clampPos(sim, x, y, pad = 42) {
  const b = sim.bounds;
  const minX = b.left + pad;
  const maxX = b.right - pad;
  const minY = b.top + pad;
  const maxY = b.bottom - pad;
  return {
    x: minX <= maxX ? Math.max(minX, Math.min(maxX, x)) : (b.left + b.right) * 0.5,
    y: minY <= maxY ? Math.max(minY, Math.min(maxY, y)) : (b.top + b.bottom) * 0.5,
  };
}

function countHelpersOfKind(sim, owner, kind) {
  let n = 0;
  for (const h of sim.helpers) {
    if (!h._dead && h.owner === owner && h.kind === kind) n++;
  }
  return n;
}

export const COUNTRY_ABILITY_HANDLERS = {
  /** 132. Chile Ball: Long rotating capsule log with Tip-Whip & Andean Tremor pulses! */
  chile: {
    onInit(sim, ball) {
      ball.state = { angDamp: 0.45, wallHits: 0, spinCd: 0 };
      ball.angularVel = (ball.owner === 1 ? 1 : -1) * 2.2;
    },
    onUpdate(sim, ball, dt) {
      ball.state.spinCd = Math.max(0, ball.state.spinCd - dt);
      if (Math.abs(ball.angularVel || 0) >= 3.4 && ball.state.spinCd <= 0) {
        ball.state.spinCd = 2.1;
        sim.addHazard(
          {
            kind: 'andes_tremor',
            owner: ball.owner,
            x: ball.x,
            y: ball.y,
            currentRadius: 42,
            expandSpeed: 310,
            dmg: 6.5,
            knockback: 230,
            stunDuration: 0.22,
            ttl: 0.52,
          },
          2
        );
        sim.emitText(ball.x, ball.y - 34, 'TERREMOTO!', '#ef4444');
        sim.emitEvent('ability', { kind: 'quake', owner: ball.owner });
      }
    },
    onWallHit(sim, ball) {
      const kick = (sim.rng() > 0.5 ? 1 : -1) * 1.2;
      ball.angularVel = Math.max(-4.2, Math.min(4.2, (ball.angularVel || 0) + kick));
      ball.state.wallHits += 1;
      if (ball.state.wallHits % 3 === 0 && ball.state.spinCd <= 0) {
        ball.state.spinCd = 1.65;
        sim.addHazard(
          {
            kind: 'andes_tremor',
            owner: ball.owner,
            x: ball.x,
            y: ball.y,
            currentRadius: 42,
            expandSpeed: 295,
            dmg: 6.0,
            knockback: 210,
            stunDuration: 0.2,
            ttl: 0.5,
          },
          2
        );
        sim.emitText(ball.x, ball.y - 34, 'ANDES TREMOR!', '#38bdf8');
      }
    },
    onBallHit(sim, ball, enemy, contactInfo) {
      const lever = contactInfo?.leverArm ?? 20;
      const spin = Math.abs(ball.angularVel || 0);
      const tipBonus = lever >= 42 ? 3.5 : lever * 0.06;
      const dmg = 4.2 + tipBonus + Math.min(4.2, spin * 0.95);
      sim.dealDamage(enemy, dmg, ball.owner, 'tip_whip');
      if (lever >= 46) {
        sim.emitText(enemy.x, enemy.y - enemy.radius - 10, 'TIP WHIP!', '#ef4444');
        const dx = enemy.x - ball.x;
        const dy = enemy.y - ball.y;
        const d = Math.hypot(dx, dy) || 1;
        enemy.vx += (dx / d) * 185;
        enemy.vy += (dy / d) * 185;
      }
    },
  },

  /** 133. Germany Ball: Autobahn drift car leaving Tire Skids & high-speed Turbo Rams! */
  germany: {
    onInit(sim, ball) {
      ball.state = {
        turnRate: 4.2,
        engineAccel: 5.4,
        lateralGrip: 3.4,
        drift: 0,
        turbo: 0,
        forwardSpeed: ball.baseSpeed,
        skidCd: 0,
        turboTimer: 1.35,
      };
    },
    onUpdate(sim, ball, dt) {
      ball.state.skidCd = Math.max(0, ball.state.skidCd - dt);
      if (ball.dashTimer <= 0) ball.state.turbo = 0;

      if ((ball.state.drift || 0) > 0.25 && ball.state.skidCd <= 0) {
        ball.state.skidCd = 0.22;
        sim.addHazard(
          {
            kind: 'tire_skid',
            owner: ball.owner,
            x: ball.x,
            y: ball.y,
            angle: ball.angle || 0,
            radius: 36,
            dmg: 2.2,
            slipAngular: 5.4,
            slowDuration: 0.35,
            tickRate: 0.45,
            ttl: 3.6,
            tickTimers: {},
          },
          6
        );
      }

      ball.state.turboTimer -= dt;
      if (ball.state.turboTimer <= 0) {
        ball.state.turboTimer = 2.45;
        ball.dashTimer = 0.52;
        ball.state.turbo = 1;
        const enemy = sim.getClosestEnemy(ball);
        if (enemy) {
          ball.state.desiredAngle = Math.atan2(enemy.y - ball.y, enemy.x - ball.x);
        }
        sim.emitText(ball.x, ball.y - 34, 'AUTOBAHN!', '#ffce00');
        sim.emitEvent('ability', { kind: 'dash', owner: ball.owner });
      }
    },
    onBallHit(sim, ball, enemy, contactInfo) {
      const fwd = contactInfo?.forwardSpeed ?? Math.hypot(ball.vx, ball.vy);
      const turboBonus = ball.dashTimer > 0 ? 3.5 : 0;
      const dmg = 3.8 + Math.min(8.2, fwd * 0.014) + turboBonus;
      sim.dealDamage(enemy, dmg, ball.owner, 'autobahn_ram');
      if (ball.dashTimer > 0 || fwd > 390) {
        sim.emitText(enemy.x, enemy.y - enemy.radius - 10, 'DRIFT RAM!', '#dd0000');
        const dx = enemy.x - ball.x;
        const dy = enemy.y - ball.y;
        const d = Math.hypot(dx, dy) || 1;
        enemy.vx += (dx / d) * 210;
        enemy.vy += (dy / d) * 210;
      }
    },
  },

  /** 134. Kazakhstan Brick: Heavy 2.1x mass wall-crushing brick & Uranium Rod pillars! */
  kazakhstan: {
    onInit(sim, ball) {
      ball.state = { uraniumCd: 0.2, wallHits: 0 };
    },
    onUpdate(sim, ball, dt) {
      ball.state.uraniumCd = Math.max(0, ball.state.uraniumCd - dt);
    },
    onBallHit(sim, ball, enemy, contactInfo) {
      const rel = contactInfo?.relativeSpeed ?? 300;
      const dmg = 6.2 + Math.min(3.3, rel * 0.005);
      sim.dealDamage(enemy, dmg, ball.owner, 'brick_crush');
      const dx = enemy.x - ball.x;
      const dy = enemy.y - ball.y;
      const d = Math.hypot(dx, dy) || 1;
      enemy.vx += (dx / d) * 290;
      enemy.vy += (dy / d) * 290;
      enemy.wallSlamBonusTimer = 1.15;
      enemy.wallSlamOwner = ball.owner;
      enemy.wallSlamBallId = ball.ballId;
      sim.emitText(enemy.x, enemy.y - enemy.radius - 10, 'POTASSIUM CRUSH!', '#fec50c');
    },
    onWallHit(sim, ball, hit) {
      ball.state.wallHits += 1;
      if (ball.state.uraniumCd <= 0) {
        ball.state.uraniumCd = 1.65;
        const pos = clampPos(sim, hit.x + hit.nx * 36, hit.y + hit.ny * 36, 48);
        sim.addHazard(
          {
            kind: 'uranium_rod',
            owner: ball.owner,
            x: pos.x,
            y: pos.y,
            radius: 44,
            dmg: 3.4,
            poisonTicks: 2,
            pushForce: 115,
            tickRate: 0.55,
            ttl: 6.5,
            tickTimers: {},
          },
          3
        );
        sim.emitText(ball.x, ball.y - 34, 'URANIUM!', '#84cc16');
        sim.emitEvent('ability', { kind: 'zone', owner: ball.owner });
      }
    },
  },

  /** 135. Tringapore: Sharp triangle corner-pierce & projectile refraction into Prism Lasers! */
  singapore: {
    onInit(sim, ball) {
      ball.state = { deflectCd: 0, prismTimer: 1.7 };
    },
    onUpdate(sim, ball, dt) {
      ball.state.deflectCd = Math.max(0, ball.state.deflectCd - dt);
      if (ball.state.deflectCd <= 0) {
        for (let i = sim.projectiles.length - 1; i >= 0; i--) {
          const p = sim.projectiles[i];
          if (p.owner === ball.owner || p.piercing) continue;
          if (Math.hypot(p.x - ball.x, p.y - ball.y) <= 130) {
            sim.addParticleBurst(p.x, p.y, '#ef3340', 8);
            sim.projectiles.splice(i, 1);
            ball.state.deflectCd = 0.42;
            const a = aimAngleToEnemy(sim, ball, 0.04);
            sim.addProjectile({
              kind: 'prism_laser',
              owner: ball.owner,
              x: ball.x + Math.cos(a) * 34,
              y: ball.y + Math.sin(a) * 34,
              vx: Math.cos(a) * 650,
              vy: Math.sin(a) * 650,
              radius: 9,
              dmg: 7.0,
              bouncesLeft: 1,
              ttl: 1.55,
              color: '#ef3340',
            });
            sim.emitText(ball.x, ball.y - 36, 'PRISM!', '#38bdf8');
            sim.emitEvent('ability', { kind: 'beamFire', owner: ball.owner });
            break;
          }
        }
      }

      ball.state.prismTimer -= dt;
      if (ball.state.prismTimer <= 0) {
        ball.state.prismTimer = 1.95;
        const a = aimAngleToEnemy(sim, ball, 0.06);
        sim.addProjectile({
          kind: 'prism_laser',
          owner: ball.owner,
          x: ball.x + Math.cos(a) * 34,
          y: ball.y + Math.sin(a) * 34,
          vx: Math.cos(a) * 570,
          vy: Math.sin(a) * 570,
          radius: 8,
          dmg: 5.0,
          bouncesLeft: 1,
          ttl: 1.5,
          color: '#f43f5e',
        });
      }
    },
    onBallHit(sim, ball, enemy, contactInfo) {
      const lever = contactInfo?.leverArm ?? 20;
      const corner = lever >= 32;
      const dmg = corner ? 8.2 : 4.2;
      sim.dealDamage(enemy, dmg, ball.owner, 'corner_pierce');
      if (corner) {
        sim.emitText(enemy.x, enemy.y - enemy.radius - 10, 'LAH!', '#f43f5e');
      }
    },
  },

  /** 136. Egypt Pyramid: Sloped armor deflection, Sand Whirl vortexes & sweeping Ra Sunbeams! */
  egypt: {
    onInit(sim, ball) {
      ball.state = { whirlTimer: 1.15, beamTimer: 2.2 };
    },
    onDamagePrevent(sim, ball, rawAmt, src, reason) {
      if (ball.stunTimer <= 0 && reason !== 'poison' && reason !== 'burn') {
        return rawAmt * 0.78;
      }
      return rawAmt;
    },
    onUpdate(sim, ball, dt) {
      ball.state.whirlTimer -= dt;
      if (ball.state.whirlTimer <= 0) {
        ball.state.whirlTimer = 2.65;
        const foe = sim.getClosestEnemy(ball);
        const pos = foe
          ? clampPos(sim, foe.x + (sim.rng() - 0.5) * 70, foe.y + (sim.rng() - 0.5) * 70, 68)
          : clampPos(sim, ball.x, ball.y, 68);
        sim.addHazard(
          {
            kind: 'sand_whirl',
            owner: ball.owner,
            x: pos.x,
            y: pos.y,
            vx: (sim.rng() - 0.5) * 36,
            vy: (sim.rng() - 0.5) * 36,
            radius: 66,
            dmg: 2.8,
            pullForce: 215,
            swirlForce: 450,
            tickRate: 0.45,
            ttl: 4.4,
            tickTimers: {},
          },
          2
        );
        sim.emitText(pos.x, pos.y - 30, 'SAND WHIRL!', '#fbbf24');
      }

      ball.state.beamTimer -= dt;
      if (ball.state.beamTimer <= 0) {
        ball.state.beamTimer = 2.5;
        const a = aimAngleToEnemy(sim, ball, 0.14);
        const len = 430;
        sim.addHazard(
          {
            kind: 'ra_sunbeam',
            owner: ball.owner,
            x1: ball.x,
            y1: ball.y,
            x2: ball.x + Math.cos(a) * len,
            y2: ball.y + Math.sin(a) * len,
            angle: a,
            rotateSpeed: (sim.rng() > 0.5 ? 1 : -1) * 0.85,
            length: len,
            width: 18,
            delay: 0.36,
            tickRate: 0.34,
            dmg: 4.8,
            ttl: 1.35,
            tickTimers: {},
          },
          2
        );
        sim.emitText(ball.x, ball.y - 36, 'RA SUNBEAM!', '#fde047');
        sim.emitEvent('ability', { kind: 'beamFire', owner: ball.owner });
      }
    },
    onBallHit(sim, ball, enemy) {
      sim.dealDamage(enemy, 4.5, ball.owner, 'pyramid_edge');
    },
  },

  /** 137. Nepalrawr: Jagged toothy predator that chomps, bleeds, lifesteals & hunts! */
  nepal: {
    onInit(sim, ball) {
      ball.state = { chomp: 0, lungeCd: 1.25 };
    },
    onUpdate(sim, ball, dt) {
      ball.state.chomp = Math.max(0, ball.state.chomp - dt);
      ball.state.lungeCd -= dt;
      if (ball.state.lungeCd <= 0) {
        const enemy = sim.getClosestEnemy(ball);
        const hunting = enemy && (enemy.poisonTimer > 0 || enemy.hp < 75);
        ball.state.lungeCd = hunting ? 1.65 : 2.0;
        if (enemy) {
          const a = Math.atan2(enemy.y - ball.y, enemy.x - ball.x);
          const sp = Math.max(ball.baseSpeed, Math.hypot(ball.vx, ball.vy));
          ball.vx = Math.cos(a) * sp;
          ball.vy = Math.sin(a) * sp;
          ball.dashTimer = hunting ? 0.25 : 0.16;
          if (hunting) {
            sim.emitText(ball.x, ball.y - 34, 'RAWR!', '#dc143c');
          }
        }
      }
    },
    onBallHit(sim, ball, enemy) {
      ball.state.chomp = 0.36;
      const bleedBonus = enemy.poisonTimer > 0 ? 2.5 : 0;
      sim.dealDamage(enemy, 6.2 + bleedBonus, ball.owner, 'chomp');
      sim.applyPoison(enemy, 2, 3, ball.owner, ball.ballId);
      sim.healBall(ball, 2.5);
      sim.addParticleBurst(enemy.x, enemy.y, '#dc143c', 8);
      sim.emitText(enemy.x, enemy.y - enemy.radius - 10, 'RAWR CHOMP!', '#dc143c');
    },
  },

  /** 138. Poland Ball: Plunger grapple reel-ins & "Can Into Space!" rocket exhaust trails! */
  poland: {
    onInit(sim, ball) {
      ball.state = { plungerTimer: 0.85, spaceTimer: 2.15, plumeCd: 0, fuel: 1 };
    },
    onUpdate(sim, ball, dt) {
      ball.state.plungerTimer -= dt;
      if (ball.state.plungerTimer <= 0) {
        ball.state.plungerTimer = 2.0;
        const a = aimAngleToEnemy(sim, ball, 0.06);
        sim.addProjectile({
          kind: 'plunger_shot',
          owner: ball.owner,
          parentId: ball.id,
          x: ball.x + Math.cos(a) * (ball.radius + 8),
          y: ball.y + Math.sin(a) * (ball.radius + 8),
          vx: Math.cos(a) * 575,
          vy: Math.sin(a) * 575,
          radius: 11,
          dmg: 5.0,
          bouncesLeft: 0,
          ttl: 1.35,
          color: '#dc143c',
        });
        sim.emitEvent('ability', { kind: 'shot', owner: ball.owner });
      }

      ball.state.spaceTimer -= dt;
      if (ball.state.spaceTimer <= 0) {
        ball.state.spaceTimer = 2.55;
        ball.dashTimer = 0.48;
        ball.state.fuel = 1;
        const a = aimAngleToEnemy(sim, ball, 0.08);
        const sp = Math.max(ball.baseSpeed, Math.hypot(ball.vx, ball.vy));
        ball.vx = Math.cos(a) * sp;
        ball.vy = Math.sin(a) * sp;
        sim.emitText(ball.x, ball.y - ball.radius - 12, 'INTO SPACE!', '#38bdf8');
        sim.emitEvent('ability', { kind: 'dash', owner: ball.owner });
      }

      if (ball.dashTimer > 0) {
        ball.state.plumeCd -= dt;
        if (ball.state.plumeCd <= 0) {
          ball.state.plumeCd = 0.12;
          sim.addHazard(
            {
              kind: 'exhaust_plume',
              owner: ball.owner,
              x: ball.x,
              y: ball.y,
              radius: 36,
              dmg: 3.4,
              tickRate: 0.38,
              ttl: 2.35,
              tickTimers: {},
            },
            6
          );
        }
      } else {
        ball.state.fuel = Math.min(1, ball.state.fuel + dt * 0.4);
      }
    },
    onBallHit(sim, ball, enemy) {
      sim.dealDamage(enemy, ball.dashTimer > 0 ? 6.5 : 4.0, ball.owner, 'rocket_ram');
    },
  },

  /** 139. UK Ball: Lobbed Teacup Mortars bursting into Hot Tea & Royal Navy Broadside Salvos! */
  uk: {
    onInit(sim, ball) {
      ball.state = { teaTimer: 1.05, broadsideTimer: 1.9 };
    },
    onUpdate(sim, ball, dt) {
      ball.state.teaTimer -= dt;
      if (ball.state.teaTimer <= 0) {
        ball.state.teaTimer = 2.25;
        const foe = sim.getClosestEnemy(ball);
        const tx = foe ? foe.x + foe.vx * 0.2 : ball.x + ball.lastDirX * 160;
        const ty = foe ? foe.y + foe.vy * 0.2 : ball.y + ball.lastDirY * 160;
        const dx = tx - ball.x;
        const dy = ty - ball.y;
        const dist = Math.hypot(dx, dy) || 1;
        const flight = Math.max(0.36, Math.min(0.85, dist / 430));
        sim.addProjectile({
          kind: 'teacup_mortar',
          owner: ball.owner,
          x: ball.x + (dx / dist) * (ball.radius + 8),
          y: ball.y + (dy / dist) * (ball.radius + 8),
          vx: (dx / dist) * (dist / flight),
          vy: (dy / dist) * (dist / flight),
          radius: 12,
          dmg: 5.5,
          teaRadius: 72,
          teaDmg: 3.2,
          teaHeal: 2,
          bouncesLeft: 0,
          ttl: flight,
          color: '#f8fafc',
        });
        sim.emitText(ball.x, ball.y - ball.radius - 10, 'TEA TIME!', '#fde047');
        sim.emitEvent('ability', { kind: 'shot', owner: ball.owner });
      }

      ball.state.broadsideTimer -= dt;
      if (ball.state.broadsideTimer <= 0) {
        ball.state.broadsideTimer = 2.15;
        const heading = Math.atan2(ball.vy || 0, ball.vx || 1);
        for (const side of [-Math.PI / 2, Math.PI / 2]) {
          for (const off of [-0.14, 0.14]) {
            const a = heading + side + off;
            sim.addProjectile({
              kind: 'broadside_salvo',
              owner: ball.owner,
              x: ball.x + Math.cos(a) * (ball.radius + 8),
              y: ball.y + Math.sin(a) * (ball.radius + 8),
              vx: Math.cos(a) * 440,
              vy: Math.sin(a) * 440,
              radius: 12,
              dmg: 4.2,
              knockback: 210,
              bouncesLeft: 1,
              ttl: 1.75,
              color: '#1e293b',
            });
          }
        }
        sim.emitText(ball.x, ball.y - ball.radius - 12, 'BROADSIDE!', '#c8102e');
        sim.emitEvent('ability', { kind: 'shot', owner: ball.owner });
      }
    },
  },

  /** 140. France Ball: En Garde Baguette Thrust + Parry riposte & Croissant Caltrop traps! */
  france: {
    onInit(sim, ball) {
      ball.state = { lungeTimer: 1.0, parryTimer: 0, caltropTimer: 1.55, stance: 0 };
    },
    onDamagePrevent(sim, ball, rawAmt, src, reason) {
      if (ball.state.parryTimer > 0 && reason !== 'poison' && reason !== 'burn') {
        sim.emitText(ball.x, ball.y - ball.radius - 12, 'PARRY!', '#38bdf8');
        return rawAmt * 0.45;
      }
      return rawAmt;
    },
    onUpdate(sim, ball, dt) {
      ball.state.parryTimer = Math.max(0, ball.state.parryTimer - dt);
      if (ball.state.parryTimer <= 0) ball.state.stance = 0;

      ball.state.lungeTimer -= dt;
      if (ball.state.lungeTimer <= 0) {
        ball.state.lungeTimer = 1.95;
        ball.state.parryTimer = 0.44;
        ball.state.stance = 1;
        ball.dashTimer = 0.24;
        const a = aimAngleToEnemy(sim, ball, 0.05);
        const sp = Math.max(ball.baseSpeed, Math.hypot(ball.vx, ball.vy));
        ball.vx = Math.cos(a) * sp;
        ball.vy = Math.sin(a) * sp;
        sim.addHazard(
          {
            kind: 'baguette_thrust',
            owner: ball.owner,
            x1: ball.x + Math.cos(a) * 20,
            y1: ball.y + Math.sin(a) * 20,
            x2: ball.x + Math.cos(a) * 145,
            y2: ball.y + Math.sin(a) * 145,
            angle: a,
            width: 22,
            delay: 0,
            dmg: 7.4,
            knockback: 210,
            ttl: 0.24,
            hitIds: {},
          },
          2
        );
        sim.emitText(ball.x, ball.y - ball.radius - 12, 'EN GARDE!', '#f8fafc');
        sim.emitEvent('ability', { kind: 'dash', owner: ball.owner });
      }

      ball.state.caltropTimer -= dt;
      if (ball.state.caltropTimer <= 0) {
        ball.state.caltropTimer = 1.75;
        const pos = clampPos(sim, ball.x, ball.y, 26);
        sim.addHazard(
          {
            kind: 'croissant_caltrop',
            owner: ball.owner,
            x: pos.x,
            y: pos.y,
            radius: 25,
            dmg: 5.8,
            slowDuration: 0.9,
            knockback: 165,
            ttl: 7.5,
          },
          4
        );
        sim.emitText(ball.x, ball.y - ball.radius - 10, 'CROISSANT!', '#fbbf24');
      }
    },
    onBallHit(sim, ball, enemy) {
      sim.dealDamage(enemy, ball.state.parryTimer > 0 ? 6.0 : 4.2, ball.owner, 'riposte');
    },
  },

  /** 141. Japan Ball: Iaijutsu blink-dashes leaving delayed Katana Cuts & Sakura Petal veils! */
  japan: {
    onInit(sim, ball) {
      ball.state = { iaiTimer: 1.35, petalTimer: 0.85 };
    },
    onUpdate(sim, ball, dt) {
      ball.state.iaiTimer -= dt;
      if (ball.state.iaiTimer <= 0) {
        ball.state.iaiTimer = 2.05;
        const foe = sim.getClosestEnemy(ball);
        const a = foe ? Math.atan2(foe.y - ball.y, foe.x - ball.x) : Math.atan2(ball.vy, ball.vx);
        const startX = ball.x;
        const startY = ball.y;
        const targetDist = foe ? Math.min(220, Math.hypot(foe.x - ball.x, foe.y - ball.y) + 75) : 175;
        const endPos = clampPos(sim, startX + Math.cos(a) * targetDist, startY + Math.sin(a) * targetDist, 54);
        ball.phaseTimer = 0.18;
        ball.dashTimer = 0.22;
        ball.x = endPos.x;
        ball.y = endPos.y;
        ball.vx = Math.cos(a) * ball.baseSpeed;
        ball.vy = Math.sin(a) * ball.baseSpeed;
        sim.addHazard(
          {
            kind: 'katana_cut',
            owner: ball.owner,
            x1: startX,
            y1: startY,
            x2: endPos.x,
            y2: endPos.y,
            angle: a,
            width: 24,
            delay: 0.26,
            dmg: 10.5,
            knockback: 185,
            ttl: 0.65,
            hitIds: {},
          },
          3
        );
        sim.addParticleBurst(startX, startY, '#fbcfe8', 8);
        sim.emitText(endPos.x, endPos.y - ball.radius - 12, 'IAIJUTSU!', '#f43f5e');
        sim.emitEvent('ability', { kind: 'dash', owner: ball.owner });
      }

      ball.state.petalTimer -= dt;
      if (ball.state.petalTimer <= 0) {
        ball.state.petalTimer = 1.45;
        const a = aimAngleToEnemy(sim, ball, 0.08);
        for (const off of [-0.26, 0, 0.26]) {
          sim.addProjectile({
            kind: 'sakura_petal',
            owner: ball.owner,
            x: ball.x + Math.cos(a + off) * (ball.radius + 8),
            y: ball.y + Math.sin(a + off) * (ball.radius + 8),
            vx: Math.cos(a + off) * 350,
            vy: Math.sin(a + off) * 350,
            radius: 9,
            dmg: 3.4,
            slowDuration: 0.55,
            swayAmp: 125,
            swayFreq: 6.5,
            swayPhase: off * 4,
            bouncesLeft: 1,
            ttl: 1.85,
            color: '#fbcfe8',
          });
        }
        sim.emitText(ball.x, ball.y - ball.radius - 10, 'SAKURA!', '#f9a8d4');
        sim.emitEvent('ability', { kind: 'shot', owner: ball.owner });
      }
    },
    onBallHit(sim, ball, enemy) {
      sim.dealDamage(enemy, 4.0, ball.owner, 'iaijutsu');
    },
  },

  /** 142. Brazil Ball: Dribbles & kicks a bouncing Soccer Ball charging into GOOOL! blasts! */
  brazil: {
    onInit(sim, ball) {
      ball.state = { kickCharge: 0, spawnCd: 0.1, steerCd: 0 };
    },
    onUpdate(sim, ball, dt) {
      ball.state.spawnCd -= dt;
      if (countHelpersOfKind(sim, ball.owner, 'soccer_ball') < 1 && ball.state.spawnCd <= 0) {
        ball.state.spawnCd = 1.0;
        const a = aimAngleToEnemy(sim, ball, 0.12);
        const pos = clampPos(sim, ball.x + Math.cos(a) * 62, ball.y + Math.sin(a) * 62, 30);
        sim.addHelper({
          kind: 'soccer_ball',
          owner: ball.owner,
          parentId: ball.id,
          x: pos.x,
          y: pos.y,
          vx: Math.cos(a) * 480,
          vy: Math.sin(a) * 480,
          radius: 22,
          angle: 0,
          dmg: 7.2,
          chargeDmg: 3.0,
          charge: 0,
          hitCooldowns: {},
        });
        sim.emitText(ball.x, ball.y - ball.radius - 12, 'GOOOL!', '#facc15');
      }

      const sb = sim.helpers.find((h) => !h._dead && h.owner === ball.owner && h.kind === 'soccer_ball');
      if (sb) {
        ball.state.kickCharge = sb.charge || 0;
        const dx = sb.x - ball.x;
        const dy = sb.y - ball.y;
        const d = Math.hypot(dx, dy);
        if (d > 10 && d < 185) {
          const curSp = Math.hypot(ball.vx, ball.vy) || ball.baseSpeed;
          const pull = 1.8 * dt;
          const nx = dx / d;
          const ny = dy / d;
          const vx = ball.vx + nx * curSp * pull;
          const vy = ball.vy + ny * curSp * pull;
          const vLen = Math.hypot(vx, vy) || 1;
          ball.vx = (vx / vLen) * curSp;
          ball.vy = (vy / vLen) * curSp;
        }
      }
    },
    onBallHit(sim, ball, enemy) {
      sim.dealDamage(enemy, 4.5, ball.owner, 'samba_kick');
      const dx = enemy.x - ball.x;
      const dy = enemy.y - ball.y;
      const d = Math.hypot(dx, dy) || 1;
      enemy.vx += (dx / d) * 165;
      enemy.vy += (dy / d) * 165;
    },
  },

  /** 143. Canada Ball: Slippery Ice Rink zones & 4-bounce scaling Hockey Puck slapshots! */
  canada: {
    onInit(sim, ball) {
      ball.state = { puckTimer: 1.0, rinkTimer: 1.7 };
    },
    onUpdate(sim, ball, dt) {
      ball.state.puckTimer -= dt;
      if (ball.state.puckTimer <= 0) {
        ball.state.puckTimer = 1.65;
        const a = aimAngleToEnemy(sim, ball, 0.08);
        sim.addProjectile({
          kind: 'hockey_puck',
          owner: ball.owner,
          x: ball.x + Math.cos(a) * (ball.radius + 8),
          y: ball.y + Math.sin(a) * (ball.radius + 8),
          vx: Math.cos(a) * 515,
          vy: Math.sin(a) * 515,
          radius: 11,
          dmg: 5.0,
          dmgPerBounce: 2.2,
          bouncesLeft: 4,
          ttl: 2.8,
          color: '#0f172a',
        });
        sim.emitText(ball.x, ball.y - ball.radius - 10, 'SLAPSHOT!', '#f8fafc');
        sim.emitEvent('ability', { kind: 'shot', owner: ball.owner });
      }

      ball.state.rinkTimer -= dt;
      if (ball.state.rinkTimer <= 0) {
        ball.state.rinkTimer = 2.65;
        const foe = sim.getClosestEnemy(ball);
        const pos = foe ? clampPos(sim, foe.x, foe.y, 76) : clampPos(sim, ball.x, ball.y, 76);
        sim.addHazard(
          {
            kind: 'ice_rink',
            owner: ball.owner,
            x: pos.x,
            y: pos.y,
            radius: 82,
            dmg: 1.8,
            chillStacks: 1,
            iceSlide: 340,
            tickRate: 0.52,
            ttl: 5.2,
            tickTimers: {},
          },
          2
        );
        sim.emitText(pos.x, pos.y - 30, 'ICE RINK!', '#7dd3fc');
      }
    },
    onBallHit(sim, ball, enemy) {
      sim.dealDamage(enemy, 4.0, ball.owner, 'bodycheck');
      sim.applyChill(enemy, 1, ball.owner, ball.ballId);
    },
  },

  /** 144. Italy Ball: Boomerang Pizza Slice Wheels & ramping Boiling Marinara puddles! */
  italy: {
    onInit(sim, ball) {
      ball.state = { pizzaTimer: 1.0, sauceTimer: 1.6 };
    },
    onUpdate(sim, ball, dt) {
      ball.state.pizzaTimer -= dt;
      if (ball.state.pizzaTimer <= 0) {
        ball.state.pizzaTimer = 1.75;
        const a = aimAngleToEnemy(sim, ball, 0.08);
        sim.addProjectile({
          kind: 'pizza_slice_wheel',
          owner: ball.owner,
          parentId: ball.id,
          x: ball.x + Math.cos(a) * (ball.radius + 10),
          y: ball.y + Math.sin(a) * (ball.radius + 10),
          vx: Math.cos(a) * 475,
          vy: Math.sin(a) * 475,
          radius: 14,
          angle: 0,
          dmg: 5.2,
          returnTimer: 0.65,
          bouncesLeft: 1,
          hitIds: {},
          ttl: 2.2,
          color: '#facc15',
        });
        sim.emitText(ball.x, ball.y - ball.radius - 10, 'PIZZA!', '#fde047');
        sim.emitEvent('ability', { kind: 'shot', owner: ball.owner });
      }

      ball.state.sauceTimer -= dt;
      if (ball.state.sauceTimer <= 0) {
        ball.state.sauceTimer = 2.3;
        const foe = sim.getClosestEnemy(ball);
        const pos = foe
          ? clampPos(sim, foe.x + foe.vx * 0.16, foe.y + foe.vy * 0.16, 66)
          : clampPos(sim, ball.x, ball.y, 66);
        sim.addHazard(
          {
            kind: 'boiling_marinara',
            owner: ball.owner,
            x: pos.x,
            y: pos.y,
            radius: 66,
            dmg: 2.4,
            rampDmg: 1.4,
            maxRampDmg: 8.5,
            tickRate: 0.42,
            ttl: 4.8,
            tickTimers: {},
          },
          3
        );
        sim.emitText(pos.x, pos.y - 26, 'MARINARA!', '#ef4444');
      }
    },
    onBallHit(sim, ball, enemy) {
      sim.dealDamage(enemy, 4.0, ball.owner, 'skillet');
    },
  },

  /** 145. Switzerland Square: Armed Neutrality armor, Gold Stacks & Alpine Fortress counter blasts! */
  switzerland: {
    onInit(sim, ball) {
      ball.state = { neutralShield: 1, goldStacks: 0, stackTimer: 1.4, fortressCd: 0 };
    },
    onDamagePrevent(sim, ball, rawAmt, src, reason) {
      if (ball.state.neutralShield > 0 && reason !== 'poison' && reason !== 'burn') {
        ball.state.goldStacks = Math.min(3, (ball.state.goldStacks || 0) + 1);
        return rawAmt * 0.7;
      }
      return rawAmt;
    },
    onUpdate(sim, ball, dt) {
      ball.state.fortressCd = Math.max(0, ball.state.fortressCd - dt);
      ball.state.stackTimer -= dt;
      if (ball.state.stackTimer <= 0) {
        ball.state.stackTimer = 1.5;
        ball.state.neutralShield = 1;
        ball.state.goldStacks = Math.min(3, (ball.state.goldStacks || 0) + 1);
      }
      if (ball.state.goldStacks >= 3 && ball.state.fortressCd <= 0) {
        ball.state.goldStacks = 0;
        ball.state.fortressCd = 1.55;
        sim.addHazard(
          {
            kind: 'alpine_fortress',
            owner: ball.owner,
            x: ball.x,
            y: ball.y,
            currentRadius: 46,
            expandSpeed: 310,
            dmg: 8.2,
            knockback: 280,
            ttl: 0.54,
          },
          2
        );
        sim.healBall(ball, 4);
        sim.emitText(ball.x, ball.y - 36, 'GOLD RESERVE!', '#facc15');
        sim.emitEvent('ability', { kind: 'shield', owner: ball.owner });
      }
    },
    onBallHit(sim, ball, enemy) {
      sim.dealDamage(enemy, 4.8, ball.owner, 'swiss_guard');
    },
  },

  /** 146. Mongolia Horse Archer: Mounted steppe kiter firing Horse Bow Arrows & Hoof Dust! */
  mongolia: {
    onInit(sim, ball) {
      ball.state = {
        turnRate: 4.8,
        engineAccel: 5.2,
        lateralGrip: 4.6,
        drift: 0,
        forwardSpeed: ball.baseSpeed,
        arrowTimer: 0.95,
        dustCd: 0.25,
        orbitDir: ball.owner === 1 ? 1 : -1,
        volleys: 0,
      };
    },
    onUpdate(sim, ball, dt) {
      const foe = sim.getClosestEnemy(ball);
      if (foe) {
        const toEnemy = Math.atan2(foe.y - ball.y, foe.x - ball.x);
        const dist = Math.hypot(foe.x - ball.x, foe.y - ball.y);
        let desired = toEnemy + ball.state.orbitDir * (Math.PI * 0.5);
        if (dist < 195) {
          desired = toEnemy + Math.PI + ball.state.orbitDir * 0.85;
        } else if (dist > 275) {
          desired = toEnemy + ball.state.orbitDir * 0.75;
        }
        const b = sim.bounds;
        const cx = (b.left + b.right) * 0.5;
        const cy = (b.top + b.bottom) * 0.5;
        if (
          ball.x < b.left + 95 ||
          ball.x > b.right - 95 ||
          ball.y < b.top + 95 ||
          ball.y > b.bottom - 95
        ) {
          const toCenter = Math.atan2(cy - ball.y, cx - ball.x);
          desired = toCenter + ball.state.orbitDir * 0.45;
        }
        ball.state.desiredAngle = desired;
      }

      ball.state.arrowTimer -= dt;
      if (ball.state.arrowTimer <= 0) {
        ball.state.arrowTimer = 1.05;
        ball.state.volleys += 1;
        const a = aimAngleToEnemy(sim, ball, 0.05);
        sim.addProjectile({
          kind: 'horse_bow_arrow',
          owner: ball.owner,
          x: ball.x + Math.cos(a) * 34,
          y: ball.y + Math.sin(a) * 34,
          vx: Math.cos(a) * 585,
          vy: Math.sin(a) * 585,
          angle: a,
          radius: 8,
          dmg: 5.2,
          bouncesLeft: 1,
          ttl: 1.65,
          color: '#ffd900',
        });
        if (ball.state.volleys % 2 === 0) {
          sim.emitText(ball.x, ball.y - 34, 'STEPPE KHAN!', '#ffd900');
        }
        sim.emitEvent('ability', { kind: 'shot', owner: ball.owner });
      }

      ball.state.dustCd -= dt;
      if (ball.state.dustCd <= 0) {
        ball.state.dustCd = 0.58;
        sim.addHazard(
          {
            kind: 'hoof_dust',
            owner: ball.owner,
            x: ball.x,
            y: ball.y,
            radius: 42,
            dmg: 1.5,
            slowDuration: 0.65,
            tickRate: 0.45,
            ttl: 2.6,
            tickTimers: {},
          },
          4
        );
      }
    },
    onBallHit(sim, ball, enemy) {
      sim.dealDamage(enemy, 3.8, ball.owner, 'trample');
    },
  },

  /** 147. South Korea Ball: APM combo stacks & rhythm Beat Drop Rings that scramble foes! */
  southkorea: {
    onInit(sim, ball) {
      ball.state = { apm: 0, beatPhase: 0, beatTimer: 1.35 };
    },
    onUpdate(sim, ball, dt) {
      ball.state.beatPhase = (ball.state.beatPhase + dt * 2.4) % (Math.PI * 2);
      ball.state.beatTimer -= dt;
      if (ball.state.beatTimer <= 0) {
        ball.state.beatTimer = 1.6;
        const stacks = Math.min(6, ball.state.apm || 0);
        sim.addHazard(
          {
            kind: 'beat_drop_ring',
            owner: ball.owner,
            x: ball.x,
            y: ball.y,
            currentRadius: ball.radius,
            expandSpeed: 335,
            dmg: 4.5 + stacks * 0.9,
            knockback: 200,
            scramble: 1.15,
            ttl: 0.54,
          },
          2
        );
        sim.emitText(
          ball.x,
          ball.y - ball.radius - 12,
          stacks >= 4 ? `BEAT DROP ${stacks}x!` : 'BEAT DROP!',
          '#ec4899'
        );
        sim.emitEvent('ability', { kind: 'shockwave', owner: ball.owner });
      }
    },
    onWallHit(sim, ball) {
      ball.state.apm = Math.min(6, (ball.state.apm || 0) + 1);
      if (ball.state.apm % 2 === 0) {
        sim.emitText(ball.x, ball.y - ball.radius - 10, `APM ${ball.state.apm}!`, '#38bdf8');
      }
    },
    onBallHit(sim, ball, enemy) {
      ball.state.apm = Math.min(6, (ball.state.apm || 0) + 1);
      sim.dealDamage(enemy, 4.0 + ball.state.apm * 0.6, ball.owner, 'apm_combo');
    },
  },

  /** 148. India Ball: Drifting Monsoon Clouds firing Lightning Arcs & spinning piercing Chakra Wheels! */
  india: {
    onInit(sim, ball) {
      ball.state = { monsoon: 0, cloudTimer: 1.35, chakraTimer: 1.15 };
    },
    onUpdate(sim, ball, dt) {
      ball.state.cloudTimer -= dt;
      if (ball.state.cloudTimer <= 0) {
        ball.state.cloudTimer = 2.7;
        ball.state.monsoon = 1;
        const foe = sim.getClosestEnemy(ball);
        const pos = foe ? clampPos(sim, foe.x, foe.y, 72) : clampPos(sim, ball.x, ball.y, 72);
        sim.addHazard(
          {
            kind: 'monsoon_cloud',
            owner: ball.owner,
            x: pos.x,
            y: pos.y,
            vx: (sim.rng() - 0.5) * 48,
            vy: (sim.rng() - 0.5) * 48,
            radius: 76,
            dmg: 2.0,
            slowDuration: 0.45,
            tickRate: 0.48,
            lightningInterval: 1.25,
            lightningTimer: 0.55,
            lightningDmg: 6.2,
            lightningRange: 210,
            ttl: 5.5,
            tickTimers: {},
          },
          2
        );
        sim.emitText(pos.x, pos.y - 30, 'MONSOON!', '#38bdf8');
      }

      ball.state.chakraTimer -= dt;
      if (ball.state.chakraTimer <= 0) {
        ball.state.chakraTimer = 1.8;
        const a = aimAngleToEnemy(sim, ball, 0.06);
        sim.addProjectile({
          kind: 'chakra_wheel',
          owner: ball.owner,
          x: ball.x + Math.cos(a) * (ball.radius + 10),
          y: ball.y + Math.sin(a) * (ball.radius + 10),
          vx: Math.cos(a) * 455,
          vy: Math.sin(a) * 455,
          angle: 0,
          radius: 16,
          dmg: 5.0,
          piercing: true,
          pierceCd: 0.42,
          hitTimers: {},
          bouncesLeft: 2,
          ttl: 2.25,
          color: '#ff9933',
        });
        sim.emitText(ball.x, ball.y - ball.radius - 10, 'CHAKRA!', '#ff9933');
        sim.emitEvent('ability', { kind: 'shot', owner: ball.owner });
      }
    },
    onBallHit(sim, ball, enemy) {
      sim.dealDamage(enemy, 4.0, ball.owner, 'chakra_hit');
    },
  },

  /** 149. Mexico Ball: Bouncing Piñata Effigy bursting Fiesta Candy & Lucha Leap slams! */
  mexico: {
    onInit(sim, ball) {
      ball.state = { pinataCd: 0.15, luchaTimer: 1.95 };
    },
    onUpdate(sim, ball, dt) {
      ball.state.pinataCd -= dt;
      if (countHelpersOfKind(sim, ball.owner, 'pinata_effigy') < 1 && ball.state.pinataCd <= 0) {
        ball.state.pinataCd = 3.0;
        const b = sim.bounds;
        const cx = (b.left + b.right) * 0.5 + (sim.rng() - 0.5) * 90;
        const cy = (b.top + b.bottom) * 0.5 + (sim.rng() - 0.5) * 90;
        const pos = clampPos(sim, cx, cy, 40);
        const ang = sim.rng() * Math.PI * 2;
        sim.addHelper({
          kind: 'pinata_effigy',
          owner: ball.owner,
          parentId: ball.id,
          x: pos.x,
          y: pos.y,
          vx: Math.cos(ang) * 145,
          vy: Math.sin(ang) * 145,
          radius: 26,
          angle: 0,
          hitsLeft: 3,
          dmg: 3.5,
          hitCooldowns: {},
          ttl: 12,
        });
        sim.emitText(pos.x, pos.y - 26, 'FIESTA!', '#facc15');
      }

      ball.state.luchaTimer -= dt;
      if (ball.state.luchaTimer <= 0) {
        ball.state.luchaTimer = 2.35;
        const a = aimAngleToEnemy(sim, ball, 0.06);
        const sp = Math.max(ball.baseSpeed, Math.hypot(ball.vx, ball.vy));
        ball.vx = Math.cos(a) * sp;
        ball.vy = Math.sin(a) * sp;
        ball.dashTimer = 0.25;
        sim.addHazard(
          {
            kind: 'lucha_leap',
            owner: ball.owner,
            x: ball.x,
            y: ball.y,
            currentRadius: ball.radius,
            expandSpeed: 310,
            dmg: 6.8,
            knockback: 235,
            stunDuration: 0.24,
            ttl: 0.48,
          },
          2
        );
        sim.emitText(ball.x, ball.y - ball.radius - 12, 'LUCHA!', '#22c55e');
        sim.emitEvent('ability', { kind: 'dash', owner: ball.owner });
      }
    },
    onBallHit(sim, ball, enemy) {
      sim.dealDamage(enemy, ball.dashTimer > 0 ? 6.5 : 4.2, ball.owner, 'lucha_slam');
    },
  },

  /** 150. Greece Ball: 2 Spartan Hoplite shieldmates, Zeus Pillar strikes & Spartan Kicks! */
  greece: {
    onInit(sim, ball) {
      ball.state = { zeusTimer: 1.65 };
      for (let i = 0; i < 2; i++) {
        sim.addHelper({
          kind: 'spartan_hoplite',
          owner: ball.owner,
          parentId: ball.id,
          orbitAngle: i * Math.PI,
          orbitRadius: ball.radius + 30,
          angularSpeed: 3.3,
          hitRadius: 18,
          hitCd: 0.45,
          dmg: 4.2,
          knockback: 215,
          blockProj: true,
          blockCd: 0,
          x: ball.x,
          y: ball.y,
          hitCooldowns: {},
        });
      }
    },
    onUpdate(sim, ball, dt) {
      ball.state.zeusTimer -= dt;
      if (ball.state.zeusTimer <= 0) {
        ball.state.zeusTimer = 2.25;
        const foe = sim.getClosestEnemy(ball);
        const pos = foe
          ? clampPos(sim, foe.x + foe.vx * 0.24, foe.y + foe.vy * 0.24, 60)
          : clampPos(sim, ball.x, ball.y, 60);
        sim.addHazard(
          {
            kind: 'zeus_pillar',
            owner: ball.owner,
            x: pos.x,
            y: pos.y,
            radius: 68,
            delay: 0.56,
            maxDelay: 0.56,
            dmg: 11.2,
            knockback: 240,
            stunDuration: 0.28,
            struck: false,
            ttl: 0.95,
          },
          2
        );
        sim.emitText(pos.x, pos.y - 32, 'ZEUS!', '#fde047');
        sim.emitEvent('ability', { kind: 'lightning', owner: ball.owner });
      }
    },
    onBallHit(sim, ball, enemy) {
      sim.dealDamage(enemy, 5.5, ball.owner, 'spartan_kick');
      const dx = enemy.x - ball.x;
      const dy = enemy.y - ball.y;
      const d = Math.hypot(dx, dy) || 1;
      enemy.vx += (dx / d) * 265;
      enemy.vy += (dy / d) * 265;
      enemy.wallSlamBonusTimer = 1.05;
      enemy.wallSlamOwner = ball.owner;
      enemy.wallSlamBallId = ball.ballId;
      sim.emitText(enemy.x, enemy.y - enemy.radius - 12, 'THIS IS SPARTA!', '#38bdf8');
    },
  },
};
