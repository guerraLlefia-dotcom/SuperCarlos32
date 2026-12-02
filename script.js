(() => {
  "use strict";

  // El mundo y el canvas usan las dimensiones originales del escenario.
  // No existe salto, altura, gravedad ni plataformas elevadas.
  const WORLD = { width: 1774, height: 887 };
  const canvas = document.getElementById("game");
  const ctx = canvas.getContext("2d");
  const status = document.getElementById("status");
  const loading = document.getElementById("loading");
  const pauseButton = document.getElementById("pause-button");
  const retryButton = document.getElementById("retry-button");
  const playAgainButton = document.getElementById("play-again-button");
  let paused = false;

  const map = new Image();
  let currentStage = 1;
  map.src = "images/stages/stage%201.png";

  const spriteSheet = new Image();
  spriteSheet.src = "images/player/player.png";

  const doorSheet = new Image();
  const dialogueBubble = new Image();
  let doorCoinAnimation = null;
  let doorAssetsReady = false;
  let doorAssetsLoaded = 0;
  function markDoorAssetLoaded() {
    doorAssetsLoaded++;
    if (doorAssetsLoaded === 2) { doorAssetsReady = true; tryStartGame(); }
  }
  doorSheet.onload = markDoorAssetLoaded;
  dialogueBubble.onload = markDoorAssetLoaded;
  doorSheet.onerror = dialogueBubble.onerror = () => {
    loading.textContent = "No se pudieron cargar los recursos de las puertas.";
  };
  doorSheet.src = "images/items/door.png";
  dialogueBubble.src = "images/items/dialogue.png";
  const DOOR_FRAMES = [
    {x:46,y:347,width:448,height:358},
    {x:557,y:347,width:179,height:358},
    {x:808,y:347,width:183,height:358},
    {x:1049,y:347,width:455,height:357}
  ];

  // Spritesheet: 9 columnas (3 frames por orientación) × 5 filas.
  // Orientaciones: frontal 0-2, lateral 3-5, espalda 6-8.
  const SHEET = {
    columns: 9,
    rows: 5,
    idleRow: 0,
    runRow: 1,
    attackRow: 2,
    damageRow: 3,
    celebrateRow: 4
  };

  // Objetos y enemigos del primer nivel.
  const LEVEL = {
    // Primera isla: jugador en el centro-izquierda y dos monos junto al puente.
    // Segunda isla: estrella centrada y tres monos patrullando a su alrededor.
    playerStart: [420, 420],
    coinPositions: [
      [230, 245], [520, 190], [675, 345], [300, 555],
      [570, 665], [1160, 245], [1450, 310], [1550, 620]
    ],
    goalPosition: [1365, 420],
    monkeys: [
      { x: 690, y: 325, radius: 46 },
      { x: 690, y: 425, radius: 46 },
      { x: 1245, y: 345, radius: 48 },
      { x: 1480, y: 345, radius: 48 },
      { x: 1365, y: 535, radius: 48 }
    ]
  };
  const player = {
    x: LEVEL.playerStart[0],
    y: LEVEL.playerStart[1], // Punto de apoyo: centro de los pies sobre el suelo.
    width: 112,
    height: 132,
    direction: "front",
    facingLeft: false,
    moving: false,
    frame: 0,
    frameTimer: 0,
    speed: 235,
    attacking: false,
    attackTimer: 0,
    attackDuration: 0.48,
    attackCooldown: 0,
    damageTimer: 0,
    knockbackX: 0,
    knockbackY: 0
  };

  const keys = new Set();
  const directionColumns = { front: 0, side: 3, back: 6 };

  let coins = LEVEL.coinPositions.map(([x,y]) => ({x,y,collected:false,animation:null,radius:25,dropped:false}));
  let goal = {x:LEVEL.goalPosition[0],y:LEVEL.goalPosition[1],animation:null,radius:38};
  function createMonkey(p, index = monkeys.length) {
    return {
      id: index, x: p.x, y: p.y, homeX: p.x, homeY: p.y,
      patrolRadius: p.radius ?? 52, angle: index * 1.7,
      state: "patrol", direction: "front", flipX: false,
      speed: 122, detectRadius: 255, contactRadius: 39,
      animation: GameSprites.create("monkey", "walkFront"),
      hitPlayerCooldown: 0, attackHit: false, defeatedTimer: 0,
      coinDropped: false
    };
  }

  function createDragon(p, index = dragons.length) {
    return {
      id:index, x:p.x, y:p.y, homeX:p.x, homeY:p.y,
      patrolRadius:p.radius ?? 72, angle:index * 2.1,
      state:"patrol", returnState:"chase", direction:"front", flipX:false,
      speed:122, detectRadius:330, contactRadius:46,
      animation:GameSprites.create("dragon","walkFront"),
      attackCooldown:1.0, attackTimer:0, hitPlayerCooldown:0,
      attackHit:false, defeatedTimer:0
    };
  }

  let monkeys = LEVEL.monkeys.map((p, index) => ({
    id:index,x:p.x,y:p.y,homeX:p.x,homeY:p.y,patrolRadius:p.radius,angle:index*1.7,
    state:"patrol",direction:"front",flipX:false,speed:122,detectRadius:255,contactRadius:39,
    animation:null,hitPlayerCooldown:0,attackHit:false,defeatedTimer:0,coinDropped:false
  }));
  let starSpawned = Boolean(LEVEL.goalPosition);
  let collectedCoins = 0;
  let playerHealth = 3;
  let damageCooldown = 0;
  let victory = false;
  let gameOver = false;
  let gameFinished = false;
  let victoryTimer = 0;
  let stageTransitioning = false;
  let stageIntroTimer = 0;
  let stageOutroTimer = 0;
  let transitionPhase = "none";
  let spritesReady = false;
  let trees = [];
  let rocks = [];
  let doors = [];
  let dragons = [];
  let fireballs = [];
  let chests = [];
  let groundKeys = [];
  let carryingKey = false;
  let maxKeySupply = 0;
  let keySupplyCreated = 0;

  function setStatus(message) {
    status.textContent = message;
  }

  function updateEnemyFacing(enemy, dx, dy) {
    if (Math.abs(dx) > Math.abs(dy)) {
      enemy.direction = "side";
      enemy.flipX = dx < 0;
    } else {
      enemy.direction = dy < 0 ? "back" : "front";
      enemy.flipX = false;
    }
  }

  function enemyWalkAnimation(enemy) {
    return enemy.direction === "side" ? "walkSide" :
      enemy.direction === "back" ? "walkBack" : "walkFront";
  }

  function enemyDefeatAnimation(enemy) {
    return enemy.direction === "side" ? "defeatedSide" :
      enemy.direction === "back" ? "defeatedBack" : "defeatedFront";
  }

  function startMonkeyDefeat(monkey) {
    if (monkey.state === "defeated") return;
    monkey.state = "defeated";
    monkey.animation.setAnimation(enemyDefeatAnimation(monkey), true);
    monkey.defeatedTimer = 0;
    if (!monkey.coinDropped) {
      monkey.coinDropped = true;
      if ((currentStage === 5 || currentStage === 6) && Math.random() < 0.45) {
        spawnKey(monkey.x, monkey.y - 18);
        setStatus("¡El enemigo ha soltado una llave!");
      } else {
        coins.push({ x: monkey.x, y: monkey.y - 12, collected: false, dropped: true,
          animation: GameSprites.create("coin", "spin"), radius: 25 });
        setStatus("¡Has derrotado al mono! Ha soltado una moneda.");
      }
    }
  }

  function attackHitsMonkey() {
    if (!player.attacking) return;
    for (const monkey of monkeys) {
      if (monkey.state === "defeated" || monkey.attackHit) continue;
      const dx = monkey.x - player.x;
      const dy = monkey.y - player.y;
      const distance = Math.hypot(dx, dy);
      if (distance > 112) continue;

      let inFront = false;
      if (player.direction === "front") inFront = dy >= -12 && Math.abs(dx) < 82;
      else if (player.direction === "back") inFront = dy <= 12 && Math.abs(dx) < 82;
      else inFront = player.facingLeft ? dx <= 15 : dx >= -15;

      if (inFront) {
        monkey.attackHit = true;
        startMonkeyDefeat(monkey);
      }
    }
  }

  function receivePlayerDamage(sourceX, sourceY) {
    const dx = player.x - sourceX;
    const dy = player.y - sourceY;
    const distance = Math.hypot(dx, dy) || 1;
    player.knockbackX = (dx / distance) * 390;
    player.knockbackY = (dy / distance) * 390;
    player.damageTimer = 0.58;
    player.attacking = false;
    player.attackTimer = 0;
    player.moving = false;
    player.frame = 0;
    player.frameTimer = 0;
  }

  function beginStageVictory() {
    if (victory) return;
    victory = true;
    victoryTimer = 0;
    transitionPhase = "outro";
    stageOutroTimer = 0;
    player.direction = "front";
    player.facingLeft = false;
    player.moving = false;
    player.attacking = false;
    player.frame = 0;
    player.frameTimer = 0;
    // Todos los enemigos activos ejecutan su animación de derrota.
    monkeys.forEach(startMonkeyDefeat);
    dragons.forEach(startDragonDefeat);
    setStatus("¡Nivel " + currentStage + " completado!");
  }

  function updateCoinsAndGoal(dt) {
    for (const coin of coins) {
      if (coin.animation) coin.animation.update(dt);
      if (coin.collected) continue;
      if (Math.hypot(player.x - coin.x, player.y - coin.y) < 43) {
        coin.collected = true;
        collectedCoins++;
        setStatus("Monedas: " + collectedCoins);
      }
    }
    goal?.animation?.update(dt);
    if (goal && !victory && Math.hypot(player.x - goal.x, player.y - goal.y) < 58) {
      beginStageVictory();
    }
  }

  function updateMonkey(monkey, dt) {
    monkey.animation?.update(dt);
    if (monkey.state === "defeated") { monkey.defeatedTimer += dt; return; }
    monkey.hitPlayerCooldown = Math.max(0, monkey.hitPlayerCooldown - dt);
    const dxToPlayer = player.x - monkey.x, dyToPlayer = player.y - monkey.y;
    const distanceToPlayer = Math.hypot(dxToPlayer, dyToPlayer);
    if (monkey.state === "patrol" && distanceToPlayer < monkey.detectRadius) {
      monkey.state = "chase";
      setStatus("¡Un mono te ha visto!");
    } else if (monkey.state === "chase" && distanceToPlayer > monkey.detectRadius * 1.45) {
      monkey.state = "patrol";
    }

    if (monkey.state === "patrol") {
      monkey.angle += dt * 1.05;
      const tx=monkey.homeX+Math.cos(monkey.angle)*monkey.patrolRadius;
      const ty=monkey.homeY+Math.sin(monkey.angle)*monkey.patrolRadius;
      const dx=tx-monkey.x, dy=ty-monkey.y;
      const length=Math.hypot(dx,dy)||1;
      const step=Math.min(length,monkey.speed*0.72*dt);
      const nextX=monkey.x+dx/length*step;
      const nextY=monkey.y+dy/length*step;
      if (canStandAt(nextX, monkey.y)) monkey.x=nextX;
      if (canStandAt(monkey.x, nextY)) monkey.y=nextY;
      updateEnemyFacing(monkey,dx,dy);
    } else if (monkey.state === "chase" && distanceToPlayer > 1) {
      const dx=dxToPlayer/distanceToPlayer, dy=dyToPlayer/distanceToPlayer;
      const nx=monkey.x+dx*monkey.speed*dt, ny=monkey.y+dy*monkey.speed*dt;
      if (canStandAt(nx,monkey.y)) monkey.x=nx; if (canStandAt(monkey.x,ny)) monkey.y=ny;
      updateEnemyFacing(monkey,dx,dy);
    }
    const contact=Math.hypot(player.x-monkey.x,player.y-monkey.y);
    if (contact<monkey.contactRadius && monkey.hitPlayerCooldown<=0 && damageCooldown<=0 && !victory) {
      playerHealth=Math.max(0,playerHealth-1); damageCooldown=1.25; monkey.hitPlayerCooldown=1.25;
      receivePlayerDamage(monkey.x,monkey.y);
      setStatus(playerHealth>0 ? "¡Un mono te ha golpeado! Vidas: "+playerHealth : "¡Te has quedado sin vidas! Recarga el nivel para intentarlo de nuevo.");
      if(playerHealth<=0){gameOver=true;player.moving=false;player.attacking=false;player.damageTimer=0;}
    }
    const desired=enemyWalkAnimation(monkey); if(monkey.animation.animationName!==desired) monkey.animation.setAnimation(desired);
    attackHitsMonkey();
  }

  function startDragonDefeat(dragon) {
    if (dragon.state === "defeated") return;
    dragon.state = "defeated";
    dragon.animation.setAnimation("defeated", true);
    dragon.defeatedTimer = 0;
    if ((currentStage === 5 || currentStage === 6) && Math.random() < 0.45) {
      spawnKey(dragon.x, dragon.y - 18);
      setStatus("¡El dragón ha soltado una llave!");
    } else setStatus("¡Has derrotado al dragón!");
  }

  function shootDragonFireball(dragon) {
    // El dragón dispara en horizontal o vertical, según la posición del jugador.
    const dx = player.x - dragon.x;
    const dy = player.y - dragon.y;
    let vx = 0, vy = 0;
    if (Math.abs(dx) >= Math.abs(dy)) vx = dx < 0 ? -1 : 1;
    else vy = dy < 0 ? -1 : 1;

    fireballs.push({
      x:dragon.x + vx * 48,
      y:dragon.y - 18 + vy * 48,
      vx:vx * 310, vy:vy * 310, life:4.2, radius:23,
      animation:GameSprites.create("fireball","fly")
    });
  }

  function attackHitsDragon(dragon) {
    if (!player.attacking || dragon.state === "defeated" || dragon.attackHit) return;
    const dx = dragon.x - player.x, dy = dragon.y - player.y;
    if (Math.hypot(dx,dy) > 118) return;
    let inFront = false;
    if (player.direction === "front") inFront = dy >= -12 && Math.abs(dx) < 88;
    else if (player.direction === "back") inFront = dy <= 12 && Math.abs(dx) < 88;
    else inFront = player.facingLeft ? dx <= 15 : dx >= -15;
    if (inFront) {
      dragon.attackHit = true;
      startDragonDefeat(dragon);
    }
  }

  function updateDragon(dragon, dt) {
    dragon.animation.update(dt);
    if (dragon.state === "defeated") {
      dragon.defeatedTimer += dt;
      return;
    }
    dragon.attackCooldown = Math.max(0, dragon.attackCooldown - dt);
    dragon.hitPlayerCooldown = Math.max(0, dragon.hitPlayerCooldown - dt);

    if (dragon.state === "attacking") {
      dragon.attackTimer -= dt;
      attackHitsDragon(dragon);
      if (dragon.attackTimer <= 0 && dragon.state !== "defeated") {
        dragon.state = dragon.returnState;
        const walkClip = enemyWalkAnimation(dragon);
        dragon.animation.setAnimation(walkClip);
      }
      return;
    }

    const dxToPlayer = player.x - dragon.x;
    const dyToPlayer = player.y - dragon.y;
    const distance = Math.hypot(dxToPlayer,dyToPlayer);
    if (dragon.state === "patrol" && distance < dragon.detectRadius) {
      dragon.state = "chase";
      setStatus("¡El dragón te ha detectado!");
    } else if (dragon.state === "chase" && distance > dragon.detectRadius * 1.45) {
      dragon.state = "patrol";
    }

    if (dragon.state === "patrol") {
      dragon.angle += dt * 0.9;
      const tx = dragon.homeX + Math.cos(dragon.angle) * dragon.patrolRadius;
      const ty = dragon.homeY + Math.sin(dragon.angle) * dragon.patrolRadius;
      const dx = tx - dragon.x, dy = ty - dragon.y;
      const length = Math.hypot(dx,dy) || 1;
      const step = Math.min(length, dragon.speed * 0.72 * dt);
      const nx = dragon.x + dx / length * step;
      const ny = dragon.y + dy / length * step;
      if (canStandAt(nx,dragon.y)) dragon.x = nx;
      if (canStandAt(dragon.x,ny)) dragon.y = ny;
      updateEnemyFacing(dragon,dx,dy);
    } else if (dragon.state === "chase" && distance > 1) {
      const dx = dxToPlayer / distance, dy = dyToPlayer / distance;
      const nx = dragon.x + dx * dragon.speed * dt;
      const ny = dragon.y + dy * dragon.speed * dt;
      if (canStandAt(nx,dragon.y)) dragon.x = nx;
      if (canStandAt(dragon.x,ny)) dragon.y = ny;
      updateEnemyFacing(dragon,dx,dy);
    }

    const contact = Math.hypot(player.x-dragon.x,player.y-dragon.y);
    if (contact < dragon.contactRadius && dragon.hitPlayerCooldown <= 0 &&
        damageCooldown <= 0 && !victory) {
      playerHealth = Math.max(0,playerHealth-1);
      damageCooldown = 1.25;
      dragon.hitPlayerCooldown = 1.25;
      receivePlayerDamage(dragon.x,dragon.y);
      setStatus(playerHealth > 0
        ? "¡El dragón te ha golpeado! Vidas: " + playerHealth
        : "¡Te has quedado sin vidas! Recarga el nivel para intentarlo de nuevo.");
      if (playerHealth <= 0) {
        gameOver = true; player.moving = false;
        player.attacking = false; player.damageTimer = 0;
      }
    }

    // Dispara a distancia cuando tiene línea de ataque y termina el enfriamiento.
    if (dragon.state === "chase" && distance < dragon.detectRadius * 0.95 &&
        distance > 105 && dragon.attackCooldown <= 0) {
      dragon.returnState = dragon.state;
      dragon.state = "attacking";
      dragon.attackTimer = 0.48;
      dragon.attackCooldown = 1.9;
      dragon.animation.setAnimation(
        dragon.direction === "side" ? "attackSide" : "attackFront", true
      );
      shootDragonFireball(dragon);
    } else {
      const desired = enemyWalkAnimation(dragon);
      if (dragon.animation.animationName !== desired) dragon.animation.setAnimation(desired);
    }
    attackHitsDragon(dragon);
  }

  function updateFireballs(dt) {
    for (let i = fireballs.length - 1; i >= 0; i--) {
      const ball = fireballs[i];
      ball.animation.update(dt);
      ball.x += ball.vx * dt;
      ball.y += ball.vy * dt;
      ball.life -= dt;
      if (Math.hypot(player.x-ball.x,player.y-ball.y) < ball.radius + FOOTPRINT_RADIUS) {
        ball.life = 0;
        if (damageCooldown <= 0 && !victory && !gameOver) {
          playerHealth = Math.max(0,playerHealth-1);
          damageCooldown = 1.25;
          receivePlayerDamage(ball.x,ball.y);
          setStatus(playerHealth > 0
            ? "¡Te ha alcanzado una bola de fuego! Vidas: " + playerHealth
            : "¡Te has quedado sin vidas! Recarga el nivel para intentarlo de nuevo.");
          if (playerHealth <= 0) {
            gameOver = true; player.moving = false;
            player.attacking = false; player.damageTimer = 0;
          }
        }
      }
      if (ball.life <= 0 || ball.x < -60 || ball.y < -60 ||
          ball.x > WORLD.width + 60 || ball.y > WORLD.height + 60) {
        fireballs.splice(i,1);
      }
    }
  }

  function drawWorldObjects() {
    if (!spritesReady) return;
    for (const tree of trees) {
      tree.animation.draw(ctx, tree.x - tree.width / 2, tree.y - tree.height, tree.width, tree.height);
    }
    for (const chest of chests) {
      chest.animation.draw(ctx, chest.x - 58, chest.y - 62, 116, 100);
      if (chest.reveal) {
        const progress = Math.min(1, chest.reveal.timer / chest.reveal.duration);
        const rise = Math.sin(progress * Math.PI) * 10;
        const size = chest.reveal.type === "enemy" ? 86 : 68;
        // El premio se dibuja centrado sobre el cofre, con una pequeña elevación.
        chest.reveal.animation.draw(ctx, chest.x-size/2, chest.y-22-rise-size/2, size, size);
      }
      if (chest.state === "closed" && Math.hypot(player.x-chest.x,player.y-chest.y)<125) {
        ctx.save(); ctx.fillStyle="#fff4cf"; ctx.strokeStyle="#51270e"; ctx.lineWidth=5;
        ctx.font="bold 22px Nunito, sans-serif"; ctx.textAlign="center";
        ctx.strokeText(carryingKey ? "E: Abrir cofre" : "Necesitas una llave",chest.x,chest.y-78);
        ctx.fillText(carryingKey ? "E: Abrir cofre" : "Necesitas una llave",chest.x,chest.y-78);
        ctx.restore();
      }
    }
    for (const key of groundKeys) {
      if (!key.collected) key.animation.draw(ctx,key.x-30,key.y-34,60,60);
    }
    for (const rock of rocks) {
      if (rock.state !== "destroyed") {
        rock.animation.draw(ctx, rock.x - rock.width / 2, rock.y - rock.height, rock.width, rock.height);
      }
    }
    for (const coin of coins) {
      if (!coin.collected) coin.animation.draw(ctx, coin.x - 41, coin.y - 41, 82, 82);
    }
    if (goal) goal.animation.draw(ctx, goal.x - 53, goal.y - 53, 106, 106);
    for (const door of doors) drawDoor(door);
    for (const monkey of monkeys) {
      if (monkey.state !== "defeated" || !monkey.animation.isFinished) {
        monkey.animation.draw(ctx, monkey.x - 44, monkey.y - 47, 88, 94, {flipX:monkey.flipX});
      }
    }
    for (const dragon of dragons) {
      if (dragon.state !== "defeated" || !dragon.animation.isFinished) {
        dragon.animation.draw(ctx, dragon.x - 64, dragon.y - 72, 128, 144, {flipX:dragon.flipX});
      }
    }
    for (const ball of fireballs) {
      ball.animation.draw(ctx, ball.x - 34, ball.y - 34, 68, 68);
    }
  }

  function drawDoor(door) {
    if (!doorAssetsReady) return;
    const frame = DOOR_FRAMES[door.frame];
    const scale = Math.min(door.width / frame.width, door.height / frame.height);
    const w = frame.width * scale, h = frame.height * scale;
    ctx.save();
    ctx.translate(door.x, door.y);
    // Mantener las puertas verticales en ambos puentes.
    ctx.rotate(0);
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(doorSheet,frame.x,frame.y,frame.width,frame.height,-w/2,-h/2,w,h);
    ctx.restore();
    if (door.state === "closed" && Math.hypot(player.x-door.x,player.y-door.y)<155) {
      const bw=112,bh=82,bx=door.x-bw/2,by=door.y-132;
      ctx.save();
      ctx.imageSmoothingEnabled=false;
      ctx.drawImage(dialogueBubble,bx,by,bw,bh);
      if (!doorCoinAnimation && window.GameSprites) {
        doorCoinAnimation = GameSprites.create("coin", "spin");
      }
      if (doorCoinAnimation) {
        // Usar el recorte animado y normalizado evita aplastar la moneda.
        doorCoinAnimation.draw(ctx, door.x-43, door.y-113, 34, 34);
      }
      ctx.fillStyle="#51270e";ctx.font="bold 25px Nunito, sans-serif";
      ctx.textAlign="left";ctx.textBaseline="middle";
      ctx.fillText(String(door.cost),door.x-3,door.y-96);
      ctx.restore();
    }
  }

  function isPlayerTouchingDoor(door) {
    // La detección usa el rectángulo de la puerta, así que funciona al
    // tocarla por arriba, abajo o cualquiera de sus laterales.
    const dx = Math.max(0, Math.abs(player.x-door.x) - door.width/2);
    const dy = Math.max(0, Math.abs(player.y-door.y) - door.height/2);
    return Math.hypot(dx,dy) <= FOOTPRINT_RADIUS + 24;
  }

  function updateDoors(dt) {
    if (doorCoinAnimation) doorCoinAnimation.update(dt);
    for (const door of doors) {
      if (door.state === "opening") {
        door.timer += dt;
        door.frame = Math.min(3,Math.floor(door.timer/0.18));
        if (door.timer >= 0.54) { door.frame=3;door.state="open";setStatus("¡Puerta abierta! Ya puedes cruzar."); }
        continue;
      }
      if (door.state !== "closed") continue;
      // Abrir automáticamente cuando la huella del jugador toca la puerta.
      if (isPlayerTouchingDoor(door)) {
        if (collectedCoins>=door.cost) {
          collectedCoins-=door.cost;door.state="opening";door.timer=0;door.frame=0;
          setStatus("Has pagado "+door.cost+" monedas. ¡Abriendo puerta!");
        } else if (!door.warned) {
          door.warned=true;setStatus("Necesitas "+door.cost+" monedas para abrir esta puerta.");
        }
      } else door.warned=false;
    }
  }

  function drawHud() {
    ctx.save();
    ctx.imageSmoothingEnabled = false;
    ctx.fillStyle = "rgba(10, 35, 65, 0.82)";
    ctx.fillRect(22, 20, 270, 54);
    ctx.strokeStyle = "#ffe08a";
    ctx.lineWidth = 3;
    ctx.strokeRect(22, 20, 270, 54);
    ctx.fillStyle = "#fff4cf";
    ctx.font = "bold 25px Nunito, sans-serif";
    ctx.textBaseline = "middle";
    ctx.fillText("Monedas: " + collectedCoins, 38, 47);
    ctx.fillText("Vidas: " + "♥".repeat(playerHealth) + "♡".repeat(3 - playerHealth), 38, 96);
    if (currentStage === 5 || currentStage === 6) {
      ctx.fillStyle = carryingKey ? "#ffe08a" : "#c8d8e8";
      ctx.fillText(carryingKey ? "Llave: ✓" : "Llave: —", 38, 125);
    }
    ctx.restore();
  }

  // Límites interiores de las zonas de hierba. El puente conecta ambas
  // islas; el agua y los bordes rocosos quedan fuera de estas áreas.
  let walkableAreas = [
    [
      [48, 290], [76, 224], [128, 179], [244, 161], [294, 91],
      [350, 43], [426, 43], [487, 105], [579, 137], [656, 174],
      [713, 228], [774, 290], [796, 357], [774, 424], [721, 492],
      [735, 584], [784, 665], [752, 701], [692, 733], [610, 749],
      [527, 733], [442, 748], [355, 728], [267, 741], [185, 710],
      [126, 665], [78, 599], [43, 505]
    ],
    [
      [978, 330], [1008, 275], [1056, 213], [1125, 185], [1205, 178],
      [1291, 137], [1368, 65], [1457, 52], [1528, 83], [1595, 139],
      [1668, 194], [1708, 267], [1725, 365], [1705, 464], [1677, 570],
      [1701, 654], [1652, 704], [1578, 739], [1491, 747], [1405, 728],
      [1317, 744], [1226, 730], [1140, 748], [1060, 715],
      [1017, 667], [1035, 603], [984, 526], [970, 438]
    ],
    // Superficie transitable del puente.
    [[770, 330], [1000, 330], [1000, 424], [770, 424]]
  ];

  const STAGE_CONFIGS = {
    1: {
      map: "images/stages/stage%201.png",
      playerStart: LEVEL.playerStart,
      coinPositions: LEVEL.coinPositions,
      goalPosition: LEVEL.goalPosition,
      monkeys: LEVEL.monkeys,
      trees: [],
      rocks: [],
      walkableAreas,
      blockedAreas: []
    },
    2: {
      map: "images/stages/stage%202.png",
      // Inicio al oeste del lago, con espacio libre alrededor del jugador.
      playerStart: [365, 435],
      coinPositions: [],
      goalPosition: null,
      // Monos repartidos por las zonas de hierba para que el jugador
      // tenga que explorar ambos lados de la isla y la zona inferior.
      monkeys: [
        { x: 265, y: 270, radius: 48 },
        // Alejado del punto inicial [365,435] para evitar contacto inmediato.
        { x: 555, y: 565, radius: 42 },
        { x: 1285, y: 250, radius: 52 },
        { x: 1450, y: 465, radius: 48 },
        { x: 865, y: 790, radius: 58 }
      ],
      trees: [
        [350, 145], [585, 145], [1260, 145], [1510, 250],
        [255, 660], [520, 720], [1255, 720], [1535, 625]
      ],
      rocks: [
        [475, 315], [1160, 320], [390, 520],
        [1380, 520], [820, 125], [1010, 750]
      ],
      // Zonas de tierra transitables: parte superior, inferior y laterales
      // rodeando el lago, además del puente central.
      // Un único contorno interior para toda la isla.
      walkableAreas: [[
        [170,190],[185,135],[235,85],[310,45],[390,30],[450,48],
        [490,90],[555,110],[620,85],[680,45],[745,28],[815,42],
        [875,68],[930,55],[985,35],[1055,35],[1120,55],[1170,90],
        [1225,115],[1280,95],[1350,90],[1425,110],[1500,145],
        [1560,195],[1585,255],[1565,305],[1595,360],[1610,420],
        [1590,480],[1565,520],[1590,585],[1580,650],[1550,710],
        [1505,755],[1440,790],[1370,815],[1300,820],[1235,795],
        [1170,785],[1100,790],[1035,810],[965,830],[890,845],
        [815,850],[745,845],[680,855],[610,835],[540,830],
        [475,850],[405,855],[345,835],[300,795],[245,785],
        [195,755],[150,710],[120,655],[85,590],[70,530],
        [70,475],[90,420],[80,355],[55,295],[55,240],[105,205]
      ]],
      // Dos zonas de agua excluidas. El espacio entre ellas es el puente.
      blockedAreas: [
        [
          [590,330],[615,300],[650,280],[660,250],[690,225],
          [720,210],[760,210],[790,230],[825,240],[855,225],
          [890,230],[920,250],[940,280],[970,295],[1010,295],
          [1045,310],[1070,335],[1085,370],[1085,385],
          [920,385],[710,385],[700,365],[675,350],[640,345],[610,340]
        ],
        [
          [710,450],[920,450],[935,475],[965,500],[1000,520],
          [1040,540],[1080,565],[1110,590],[1125,615],[1110,640],
          [1080,660],[1045,680],[1005,695],[965,710],[925,715],
          [885,705],[845,690],[810,670],[775,650],[740,630],
          [710,610],[680,590],[650,575],[620,565],[590,550],
          [570,530],[585,510],[615,495],[650,485],[680,470]
        ]
      ]
    },
    3: {
      map: "images/stages/stage%203.png",
      playerStart: [768,500],
      coinPositions: [
        // Menos monedas en la plataforma central para evitar la concentración.
        [680,445],[820,445],
        [585,110],[690,70],[820,95],[930,145],
        [560,205],[690,250],[850,260],[960,220],
        [350,700],[1180,700],[1300,820],[230,820]
      ],
      goalPosition: null,
      monkeys: [
        {x:620,y:145,radius:42},{x:900,y:170,radius:46},
        {x:300,y:720,radius:48},{x:1240,y:730,radius:48}
      ],
      trees: [[610,90],[930,115],[350,610],[1280,620],[520,840],[1090,850]],
      rocks: [[600,225],[880,230],[250,760],[500,880],[1120,760],[1390,820]],
      // La estrella solo puede salir de rocas en las dos islas tras las puertas.
      starEligibleRocks: [[250,760],[500,880],[1120,760],[1390,820]],
      doors: [
        {x:600,y:565,angle:0,cost:5},
        {x:940,y:565,angle:0,cost:8}
      ],
      walkableAreas: [
        [[500,275],[480,220],[500,155],[550,85],[625,35],[715,12],[805,25],[895,70],[970,140],[1010,205],[1000,265],[950,310],[865,335],[770,340],[675,330],[575,315]],
        [[18,710],[35,620],[100,545],[195,500],[295,490],[405,505],[520,540],[610,600],[660,680],[680,775],[650,865],[580,930],[480,965],[365,970],[250,945],[145,900],[65,830]],
        [[890,710],[905,625],[970,555],[1070,510],[1180,495],[1300,505],[1410,545],[1490,610],[1520,705],[1520,805],[1480,875],[1400,930],[1300,965],[1180,965],[1070,935],[980,880],[920,805]],
        [[645,425],[675,390],[725,375],[810,375],[860,400],[890,445],[890,505],[860,550],[805,575],[730,575],[675,550],[640,500]],
        [[710,255],[820,255],[820,420],[710,420]],
        [[480,520],[665,445],[715,515],[520,625]],
        [[820,515],[870,445],[1060,535],[1025,625]]
      ],
    },
    4: {
      map: "images/stages/stage%204.png",
      playerStart: [770, 735],
      coinPositions: [
        [230,690],[420,535],[570,835],[900,755],
        [1090,520],[1375,810],[620,145],[980,175]
      ],
      goalPosition: null,
      // Dos monos y tres dragones patrullan distintas zonas de la isla.
      monkeys: [
        {x:600,y:560,radius:48},
        {x:1040,y:825,radius:54}
      ],
      dragons: [
        {x:390,y:690,radius:72},
        {x:1120,y:650,radius:76},
        {x:1390,y:760,radius:68}
      ],
      trees: [
        [170,505],[430,455],[650,875],
        [1010,455],[1430,630],[1270,870],
        [575,125],[1035,155]
      ],
      // Más rocas para explorar y conseguir monedas antes de abrir el puente.
      rocks: [
        [300,620],[555,735],[930,545],
        [1320,755],[760,180],[980,265],
        [190,770],[470,835],[740,560],[1180,855],
        [1450,535],[890,105]
      ],
      // La estrella solo puede aparecer en rocas de la isla pequeña,
      // situada al otro lado de la puerta. La última roca elegible rota
      // garantiza que el objetivo siempre termine apareciendo.
      starEligibleRocks: [
        [760,180],[980,265],[890,105]
      ],
      // Puerta única en el puente hacia la isla norte.
      doors: [{x:800,y:365,angle:0,cost:10}],
      walkableAreas: [
        // Isla pequeña del norte.
        [[445,170],[465,115],[520,65],[590,35],[680,28],[770,35],
         [855,55],[940,45],[1030,70],[1100,115],[1145,175],
         [1130,240],[1085,290],[1005,320],[910,325],[820,315],
         [730,305],[640,325],[555,305],[490,265]],
        // Isla principal.
        [[25,650],[45,555],[105,490],[190,445],[285,420],
         [390,420],[490,445],[590,430],[690,425],[790,435],
         [890,430],[990,415],[1090,420],[1190,415],[1300,420],
         [1400,450],[1480,505],[1510,585],[1510,690],
         [1500,775],[1450,850],[1370,910],[1270,940],
         [1160,935],[1050,910],[950,925],[850,915],
         [750,935],[650,945],[550,920],[450,930],
         [350,910],[250,890],[155,850],[75,790],[30,720]],
        // Puente que conecta las dos islas.
        [[720,265],[880,265],[880,450],[720,450]]
      ],
      blockedAreas: []
    },
    5: {
      map: "images/stages/stage%205.png",
      playerStart: [760, 785],
      coinPositions: [[700,155],[280,455],[1270,455],[760,900],[470,760],[1080,760]],
      goalPosition: null,
      monkeys: [
        {x:620,y:180,radius:45},{x:865,y:225,radius:48},
        {x:135,y:455,radius:45},{x:360,y:535,radius:48},
        {x:1160,y:420,radius:48},{x:1390,y:555,radius:45},
        {x:575,y:825,radius:48},{x:930,y:865,radius:48}
      ],
      dragons: [],
      // Árboles dentro de las islas; ninguno ocupa los cuatro puentes.
      trees: [[555,95],[950,130],[180,365],[250,580],[1260,405],[1470,555],[490,875],[1010,900]],
      rocks: [[510,210],[900,255],[105,545],[400,400],[1120,540],[1450,410],[510,850],[980,800]],
      starEligibleRocks: [],
      // Dos cofres por isla, alejados de las entradas de los puentes.
      chests: [[640,135],[820,180],[150,445],[270,555],[1250,420],[1400,565],[600,825],[925,865]],
      keyPositions: [[300,360],[760,90],[1290,650],[760,950]],
      walkableAreas: [
        [[485,40],[560,12],[670,8],[790,22],[900,55],[990,115],[1030,185],[1005,250],[950,292],[850,315],[735,315],[620,285],[530,235],[490,165]],
        [[8,360],[45,300],[115,265],[210,245],[315,265],[405,310],[475,380],[505,465],[480,555],[420,625],[325,665],[220,675],[115,635],[40,565],[8,475]],
        [[1030,350],[1085,290],[1185,255],[1300,260],[1405,300],[1490,365],[1525,450],[1510,550],[1460,625],[1370,675],[1260,690],[1150,655],[1065,590],[1020,500]],
        [[400,700],[450,645],[545,610],[655,595],[785,605],[905,620],[1010,665],[1080,735],[1105,825],[1070,900],[990,955],[875,990],[740,1005],[610,980],[500,940],[425,875],[390,790]],
        [[430,300],[510,245],[565,300],[500,385],[440,435]],
        [[980,270],[1060,315],[1015,405],[940,360]],
        [[430,555],[520,610],[470,690],[385,635]],
        [[980,600],[1070,570],[1120,650],[1030,700]]
      ],
      blockedAreas: []
    },
    6: {
      map: "images/stages/stage%206.png",
      playerStart: [365, 470],
      coinPositions: [
        [230,180],[500,260],[600,610],[300,700],[520,760],
        [1150,180],[1390,250],[1510,570],[1300,740],[1120,650]
      ],
      goalPosition: null,
      monkeys: [
        {x:210,y:310,radius:48},{x:500,y:470,radius:52},
        {x:340,y:690,radius:50},{x:1130,y:280,radius:48},
        {x:1430,y:430,radius:52},{x:1370,y:700,radius:50}
      ],
      dragons: [
        {x:550,y:180,radius:70},{x:620,y:610,radius:72},
        {x:1160,y:610,radius:74},{x:1510,y:300,radius:70}
      ],
      trees: [
        [185,120],[470,120],[570,390],[190,590],[500,790],
        [1120,115],[1480,135],[1550,510],[1120,720],[1390,810]
      ],
      rocks: [
        [300,250],[590,300],[130,470],[430,590],[570,740],
        [1100,230],[1480,250],[1540,650],[1190,730],[1370,520]
      ],
      chests: [
        [250,390],[500,650],[610,450],
        [1120,390],[1390,610],[1510,450]
      ],
      // La estrella solo se asigna a uno de los cofres de la isla derecha.
      starEligibleChestIndices: [3,4,5],
      // En este nivel la estrella se consigue exclusivamente en un cofre.
      starEligibleRocks: [],
      keyPositions: [[420,330],[230,730],[600,190],[1260,500]],
      doors: [
        {x:855,y:245,angle:0,cost:6},
        {x:855,y:565,angle:0,cost:6}
      ],
      walkableAreas: [
        // Isla izquierda: contorno interior de la tierra.
        [[18,340],[35,250],[80,165],[150,105],[245,55],[350,35],[440,65],[520,115],[600,155],[685,205],[725,270],[710,340],[690,405],[720,470],[690,545],[650,620],[600,705],[530,785],[440,825],[340,825],[245,800],[155,760],[75,690],[25,600],[8,490],[10,410]],
        // Isla derecha.
        [[990,275],[1025,205],[1080,145],[1160,105],[1230,45],[1330,35],[1420,65],[1500,120],[1580,190],[1640,285],[1658,390],[1635,500],[1600,600],[1545,700],[1480,775],[1390,820],[1290,815],[1200,785],[1125,740],[1060,680],[1010,610],[975,540],[970,445],[980,360]],
        // Puente superior.
        [[730,195],[975,195],[975,305],[730,305]],
        // Puente inferior.
        [[730,500],[975,500],[975,635],[730,635]]
      ],
      blockedAreas: [
        // Agua central y silueta de la calavera. Se deja libre el puente superior.
        [[700,315],[745,315],[790,315],[830,325],[875,315],[920,315],[970,330],[1000,375],[1000,450],[970,480],[925,495],[880,495],[830,495],[780,495],[735,480],[700,450],[680,400],[680,350]]
      ]
    }
  };
  // Configuración activa del nivel; debe existir antes de configurar entidades.
  let activeLevelConfig = STAGE_CONFIGS[1];
  let blockedAreas = [];

  function configureLevelEntities(config) {
    activeLevelConfig = config;
    walkableAreas = config.walkableAreas;
    blockedAreas = config.blockedAreas || [];
    coins = config.coinPositions.map(([x, y]) => ({
      x, y, collected: false, animation: GameSprites.create("coin", "spin"),
      radius: 25, dropped: false
    }));
    goal = config.goalPosition ? {
      x: config.goalPosition[0], y: config.goalPosition[1],
      animation: GameSprites.create("star", "idle"), radius: 38
    } : null;
    starSpawned = Boolean(config.goalPosition);
    monkeys = config.monkeys.map((p, index) => createMonkey(p, index));
    dragons = (config.dragons || []).map((p, index) => createDragon(p, index));
    fireballs = [];
    trees = config.trees.map(([x, y]) => ({
      x, y, width: 124, height: 126, radius: 23,
      animation: GameSprites.create("tree", "idle")
    }));
    const eligibleStarRockKeys = new Set(
      (config.starEligibleRocks || config.rocks).map(([x, y]) => x + "," + y)
    );
    rocks = config.rocks.map(([x, y]) => ({
      x, y, width: 78, height: 72, radius: 27,
      starEligible: eligibleStarRockKeys.has(x + "," + y),
      state: "intact", animation: GameSprites.create("rock", "idle")
    }));
    doors = (config.doors || []).map((d, index) => ({
      id:index, x:d.x, y:d.y, angle:d.angle || 0, cost:d.cost,
      radius:76, state:"closed", frame:0, timer:0, warned:false,
      width:148, height:118
    }));
    chests = (config.chests || []).map(([x,y],index) => ({
      id:index,x,y,state:"closed",animation:GameSprites.create("chest","closed"),reward:null,reveal:null
    }));
    maxKeySupply = chests.length;
    keySupplyCreated = 0;
    groundKeys = [];
    (config.keyPositions || []).forEach(([x,y]) => spawnKey(x,y));
    const rewards = ["key","coin","enemy","key","coin","enemy","coin"];
    const eligibleStarIndices = config.starEligibleChestIndices || chests.map((_,index) => index);
    const starIndex = eligibleStarIndices.length
      ? eligibleStarIndices[Math.floor(Math.random() * eligibleStarIndices.length)] : -1;
    chests.forEach((chest,index) => {
      if (index === starIndex) { chest.reward = "star"; return; }
      let reward = rewards[(index + Math.floor(Math.random()*rewards.length)) % rewards.length];
      if (reward === "key") {
        if (keySupplyCreated < maxKeySupply) keySupplyCreated++;
        else reward = "coin";
      }
      chest.reward = reward;
    });
    carryingKey = false;
  }

  function spawnKey(x,y,reservedReward=false) {
    // Las llaves asignadas a cofres ya están contabilizadas al crear el nivel.
    if (!reservedReward) {
      if (keySupplyCreated >= maxKeySupply) return false;
      keySupplyCreated++;
    }
    groundKeys.push({x,y,collected:false,animation:GameSprites.create("key","spin")});
    return true;
  }

  function openNearbyChest() {
    const chest = chests.find(item => item.state === "closed" &&
      Math.hypot(player.x-item.x,player.y-item.y) < 112);
    if (!chest) return false;
    if (!carryingKey) {
      setStatus("Necesitas encontrar una llave para abrir este cofre.");
      return true;
    }
    carryingKey = false;
    chest.state = "opening";
    chest.animation.setAnimation("open",true);
    setStatus("¡Has abierto un cofre!");
    return true;
  }

  function revealChestReward(chest) {
    const type = chest.reward;
    const sprite = type === "star" ? GameSprites.create("star","idle")
      : type === "coin" ? GameSprites.create("coin","spin")
      : type === "key" ? GameSprites.create("key","spin")
      : GameSprites.create("monkey","walkFront");
    // Mantener el premio visible el tiempo suficiente para reconocerlo,
    // especialmente la estrella antes de activar la victoria.
    chest.reveal = {type,animation:sprite,timer:0,duration:type === "star" ? 2.6 : 1.65};
    setStatus(type === "star" ? "¡Un brillo misterioso...!" : "¡El cofre ha revelado su sorpresa!");
  }

  function resolveChestReward(chest) {
    chest.reveal = null;
    if (chest.reward === "star") {
      setStatus("¡Has encontrado LA ESTRELLA!");
      beginStageVictory();
    } else if (chest.reward === "coin") {
      coins.push({x:chest.x,y:chest.y-82,collected:false,dropped:true,
        animation:GameSprites.create("coin","spin"),radius:25});
      setStatus("¡El cofre contenía una moneda!");
    } else if (chest.reward === "key") {
      spawnKey(chest.x,chest.y-82,true);
      setStatus("¡El cofre contenía otra llave!");
    } else {
      const spawnX = canStandAt(chest.x+90,chest.y) ? chest.x+90 : chest.x-90;
      monkeys.push(createMonkey({x:spawnX,y:chest.y,radius:42},monkeys.length));
      setStatus("¡Sorpresa! ¡Ha salido un enemigo del cofre!");
    }
  }

  function updateKeysAndChests(dt) {
    for (const chest of chests) {
      if (chest.state === "opening") {
        chest.animation.update(dt);
        if (chest.animation.isFinished) {
          chest.state = "open";
          revealChestReward(chest);
        }
      }
      if (chest.reveal) {
        chest.reveal.timer += dt;
        chest.reveal.animation.update(dt);
        if (chest.reveal.timer >= chest.reveal.duration) resolveChestReward(chest);
      }
    }
    // Se recorre al revés para retirar la llave del mundo en el mismo instante
    // en que el jugador la toca, sin dejar restos visibles en el suelo.
    for (let i = groundKeys.length - 1; i >= 0; i--) {
      const key = groundKeys[i];
      key.animation.update(dt);
      if (!carryingKey && Math.hypot(player.x-key.x,player.y-key.y) < Math.max(62, FOOTPRINT_RADIUS + 34)) {
        groundKeys.splice(i,1);
        carryingKey = true;
        setStatus("¡Has recogido una llave! Busca un cofre.");
      }
    }
  }

  function spawnRockReward(rock) {
    const roll = Math.random();

    // Contamos también las rocas que ya están rompiéndose: si varias se
    // destruyen casi a la vez, ninguna puede saltarse la garantía.
    const eligibleRock = activeLevelConfig.starEligibleRocks
      ? rock.starEligible
      : true;
    const unresolvedEligibleRocks = rocks.filter(candidate =>
      candidate.starEligible &&
      (candidate.state === "intact" || candidate.state === "breaking")
    ).length;
    const isLastEligibleRock = eligibleRock && unresolvedEligibleRocks === 0;

    // En el Stage 3, solo las rocas de las dos islas tras las puertas
    // pueden contener la estrella. La última de esas rocas la garantiza.
    if (!starSpawned && eligibleRock && (roll >= 0.85 || isLastEligibleRock)) {
      goal = {
        x: rock.x,
        y: rock.y - 8,
        animation: GameSprites.create("star", "idle"),
        radius: 38
      };
      starSpawned = true;
      setStatus("¡Ha aparecido la estrella! Encuéntrala y tócala para completar el nivel.");
      return;
    }

    if ((currentStage === 5 || currentStage === 6) && roll < 0.32) {
      spawnKey(rock.x, rock.y - 18);
      setStatus("¡La roca ha escondido una llave!");
      return;
    }
    if (roll < (starSpawned ? 0.65 : 0.55)) {
      coins.push({
        x: rock.x,
        y: rock.y - 12,
        collected: false,
        dropped: true,
        animation: GameSprites.create("coin", "spin"),
        radius: 25
      });
      setStatus("¡La roca ha soltado una moneda!");
      return;
    }

    // El mono aparece junto a la roca, buscando una posición libre.
    const offsets = [
      [58, 0], [-58, 0], [0, 58], [0, -58],
      [78, 42], [-78, 42], [78, -42], [-78, -42]
    ];
    const spawnPoint = offsets
      .map(([dx, dy]) => ({ x: rock.x + dx, y: rock.y + dy }))
      .find(point => canStandAt(point.x, point.y)) || { x: rock.x, y: rock.y };

    const monkey = createMonkey(
      { x: spawnPoint.x, y: spawnPoint.y, radius: 48 },
      monkeys.length
    );
    monkeys.push(monkey);
    setStatus("¡Cuidado! ¡Ha salido un mono de la roca!");
  }

  function updateRocks(dt) {
    for (const rock of rocks) {
      if (rock.state !== "breaking") continue;
      rock.animation.update(dt);
      if (rock.animation.isFinished) {
        rock.state = "destroyed";
        spawnRockReward(rock);
      }
    }
  }

  function attackHitsRock() {
    if (!player.attacking) return;
    for (const rock of rocks) {
      if (rock.state !== "intact") continue;
      const dx = rock.x - player.x;
      const dy = rock.y - player.y;
      let forwardDistance;
      let lateralDistance;
      if (player.direction === "front") {
        forwardDistance = dy;
        lateralDistance = Math.abs(dx);
      } else if (player.direction === "back") {
        forwardDistance = -dy;
        lateralDistance = Math.abs(dx);
      } else {
        forwardDistance = player.facingLeft ? -dx : dx;
        lateralDistance = Math.abs(dy);
      }

      // El golpe solo alcanza lo que está delante del jugador, no objetos
      // que estén a su lado o detrás de él.
      if (forwardDistance < -12 || forwardDistance > 112 || lateralDistance > 62) continue;
      rock.state = "breaking";
      rock.animation.setAnimation("destroy", true);
      setStatus("¡Has golpeado una roca!");
      break;
    }
  }

  const FOOTPRINT_RADIUS = 10;
  const FOOTPRINT_SAMPLES = [
    [0, 0], [FOOTPRINT_RADIUS, 0], [-FOOTPRINT_RADIUS, 0],
    [0, FOOTPRINT_RADIUS], [0, -FOOTPRINT_RADIUS],
    [7, 7], [-7, 7], [7, -7], [-7, -7]
  ];

  // La nueva hoja está organizada en celdas fijas de 170 × 205 px.
  // Nunca recortamos el dibujo: cada frame usa su celda completa.
  let spriteFrames = [];
  let spriteScale = 1;
  let cellWidth = 0;
  let cellHeight = 0;

  function findCellFootAnchor(imageData, imageWidth, left, top, width, height) {
    // Algunos frames contienen píxeles sueltos debajo de los zapatos.
    // Buscamos el componente conectado más grande para identificar el cuerpo
    // del personaje e ignorar esos restos y efectos aislados.
    const visited = new Uint8Array(width * height);
    const queue = new Int32Array(width * height);
    let bestArea = 0;
    let bestBottom = -1;
    let bestFootLeft = width;
    let bestFootRight = -1;

    for (let startY = 0; startY < height; startY++) {
      for (let startX = 0; startX < width; startX++) {
        const startIndex = startY * width + startX;
        if (visited[startIndex]) continue;

        const alpha = imageData[
          ((top + startY) * imageWidth + left + startX) * 4 + 3
        ];
        if (alpha <= 8) {
          visited[startIndex] = 1;
          continue;
        }

        let head = 0;
        let tail = 0;
        let area = 0;
        let componentBottom = -1;
        let footLeft = width;
        let footRight = -1;

        queue[tail++] = startIndex;
        visited[startIndex] = 1;

        while (head < tail) {
          const index = queue[head++];
          const x = index % width;
          const y = Math.floor(index / width);
          area++;

          if (y > componentBottom) {
            componentBottom = y;
            footLeft = x;
            footRight = x;
          } else if (y >= componentBottom - 2) {
            footLeft = Math.min(footLeft, x);
            footRight = Math.max(footRight, x);
          }

          for (let oy = -1; oy <= 1; oy++) {
            for (let ox = -1; ox <= 1; ox++) {
              if (ox === 0 && oy === 0) continue;
              const nx = x + ox;
              const ny = y + oy;
              if (nx < 0 || nx >= width || ny < 0 || ny >= height) continue;

              const nextIndex = ny * width + nx;
              if (visited[nextIndex]) continue;
              visited[nextIndex] = 1;

              const nextAlpha = imageData[
                ((top + ny) * imageWidth + left + nx) * 4 + 3
              ];
              if (nextAlpha > 8) queue[tail++] = nextIndex;
            }
          }
        }

        if (area > bestArea) {
          bestArea = area;
          bestBottom = componentBottom;
          bestFootLeft = footLeft;
          bestFootRight = footRight;
        }
      }
    }

    if (bestBottom < 0) return { x: width / 2, y: height - 1 };

    return {
      x: (bestFootLeft + bestFootRight) / 2,
      y: bestBottom
    };
  }
  function prepareSpriteFrames() {
    const frameCanvas = document.createElement("canvas");
    frameCanvas.width = spriteSheet.naturalWidth;
    frameCanvas.height = spriteSheet.naturalHeight;
    const frameCtx = frameCanvas.getContext("2d", { willReadFrequently: true });
    frameCtx.drawImage(spriteSheet, 0, 0);

    cellWidth = spriteSheet.naturalWidth / SHEET.columns;
    cellHeight = spriteSheet.naturalHeight / SHEET.rows;

    if (!Number.isInteger(cellWidth) || !Number.isInteger(cellHeight)) {
      throw new Error("El spritesheet debe dividirse exactamente en 9 columnas y 5 filas.");
    }

    const pixels = frameCtx.getImageData(
      0, 0, frameCanvas.width, frameCanvas.height
    ).data;

    spriteFrames = [];

    for (let row = 0; row < SHEET.rows; row++) {
      for (let col = 0; col < SHEET.columns; col++) {
        const left = col * cellWidth;
        const top = row * cellHeight;
        const anchor = findCellFootAnchor(
          pixels, frameCanvas.width, left, top, cellWidth, cellHeight
        );

        spriteFrames.push({
          x: left,
          y: top,
          width: cellWidth,
          height: cellHeight,
          anchorX: anchor.x,
          anchorY: anchor.y
        });
      }
    }

    // En la animación de caminar, algunas poses levantan un pie y la
    // caja del personaje queda más alta dentro de su celda. Alineamos los
    // tres fotogramas de cada orientación con la misma línea de suelo.
    // Esto evita que el sprite suba y baje al avanzar la animación.
    const walkRowStart = SHEET.runRow * SHEET.columns;
    for (const firstColumn of [0, 3]) {
      const walkFrames = [0, 1, 2].map(offset =>
        spriteFrames[walkRowStart + firstColumn + offset]
      );
      const sharedGroundY = Math.max(...walkFrames.map(frame => frame.anchorY));
      walkFrames.forEach(frame => {
        frame.anchorY = sharedGroundY;
      });

      // Los sprites laterales ya están centrados visualmente dentro de
      // sus celdas. No debemos recalcular X desde la anchura de los pies:
      // su separación cambia entre poses y provoca un salto lateral aparente.
      if (firstColumn === 3) {
        walkFrames.forEach(frame => {
          frame.anchorX = cellWidth / 2;
        });
      }
    }

    // Una escala única para todas las celdas, sin ajustes por fotograma.
    spriteScale = Math.min(
      player.width / cellWidth,
      player.height / cellHeight
    );
  }

  let lastTime = 0;
  let mapReady = false;
  let spriteReady = false;

  function pointInPolygon(x, y, polygon, edgeTolerance = 0) {
    // En los niveles 5 y 6 se admite una pequeña tolerancia en el borde
    // para evitar que la huella quede bloqueada por redondeos del polígono.
    if (edgeTolerance > 0) {
      for (let i=0,j=polygon.length-1;i<polygon.length;j=i++) {
        const ax=polygon[j][0], ay=polygon[j][1];
        const bx=polygon[i][0], by=polygon[i][1];
        const vx=bx-ax, vy=by-ay;
        const length2=vx*vx+vy*vy || 1;
        const t=Math.max(0,Math.min(1,((x-ax)*vx+(y-ay)*vy)/length2));
        if (Math.hypot(x-(ax+t*vx),y-(ay+t*vy))<=edgeTolerance) return true;
      }
    }
    let inside = false;
    for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
      const a = polygon[i];
      const b = polygon[j];
      const crosses = ((a[1] > y) !== (b[1] > y)) &&
        (x < (b[0] - a[0]) * (y - a[1]) / ((b[1] - a[1]) || 0.00001) + a[0]);
      if (crosses) inside = !inside;
    }
    return inside;
  }

  function canStandAt(x, y) {
    // La huella completa debe quedar dentro de la isla y fuera de los lagos.
    const edgeTolerance = currentStage === 5 || currentStage === 6 ? 7 : 0;
    const insideLand = FOOTPRINT_SAMPLES.every(([ox, oy]) =>
      walkableAreas.some(area => pointInPolygon(x+ox,y+oy,area,edgeTolerance))
    );
    if (!insideLand) return false;

    const outsideWater = FOOTPRINT_SAMPLES.every(([ox, oy]) =>
      blockedAreas.every(area => !pointInPolygon(x + ox, y + oy, area))
    );
    if (!outsideWater) return false;

    const blockedByTree = trees.some(tree =>
      Math.hypot(x - tree.x, y - (tree.y - 20)) < tree.radius + FOOTPRINT_RADIUS
    );
    if (blockedByTree) return false;

    const blockedByRock = rocks.some(rock =>
      rock.state !== "destroyed" &&
      Math.hypot(x - rock.x, y - rock.y) < rock.radius + FOOTPRINT_RADIUS
    );
    if (blockedByRock) return false;
    // La puerta cerrada bloquea con el mismo rectángulo que usa el contacto.
    // Al comenzar a abrirse deja de bloquear para permitir el paso inmediato.
    return !doors.some(door => door.state === "closed" && (() => {
      const dx=Math.max(0,Math.abs(x-door.x)-door.width/2);
      const dy=Math.max(0,Math.abs(y-door.y)-door.height/2);
      return Math.hypot(dx,dy)<=FOOTPRINT_RADIUS;
    })());
  }

  function getFrameColumn() {
    return directionColumns[player.direction] + (player.frame % 3);
  }

  function drawPlayer() {
    if (!spriteReady) return;

    const row = victory ? SHEET.celebrateRow :
      (player.damageTimer > 0 ? SHEET.damageRow :
        (player.attacking ? SHEET.attackRow :
          (player.moving ? SHEET.runRow : SHEET.idleRow)));
    const column = victory ? (player.frame % 3) : getFrameColumn();
    const frame = spriteFrames[row * SHEET.columns + column];
    if (!frame) return;

    // Se dibuja la celda COMPLETA (170 × 205), nunca un recorte variable.
    // El apoyo inferior detectado dentro de la celda se alinea con player.x/y.
    const drawWidth = cellWidth * spriteScale;
    const drawHeight = cellHeight * spriteScale;
    const drawX = player.x - frame.anchorX * spriteScale;
    const drawY = player.y - frame.anchorY * spriteScale;

    ctx.save();
    ctx.fillStyle = "rgba(12, 39, 54, 0.32)";
    ctx.beginPath();
    ctx.ellipse(player.x, player.y - 3, 25, 9, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    ctx.save();
    if (player.direction === "side" && player.facingLeft) {
      ctx.translate(player.x * 2, 0);
      ctx.scale(-1, 1);
    }
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(
      spriteSheet,
      frame.x, frame.y, frame.width, frame.height,
      drawX, drawY, drawWidth, drawHeight
    );
    ctx.restore();
  }

  function startAttack() {
    if (player.attacking || player.attackCooldown > 0) return;

    player.attacking = true;
    player.moving = false;
    player.attackTimer = 0;
    player.frame = 0;
    player.frameTimer = 0;
    player.attackCooldown = player.attackDuration;
    status.textContent = "¡Ataque con martillo!";
  }

  function update(dt) {
    if (paused || gameOver || gameFinished) return;
    updateKeysAndChests(dt);
    if (stageIntroTimer > 0) {
      stageIntroTimer = Math.max(0, stageIntroTimer - dt);
      coins.forEach(coin => coin.animation?.update(dt));
      goal?.animation?.update(dt);
      monkeys.forEach(monkey => monkey.animation?.update(dt));
      dragons.forEach(dragon => dragon.animation?.update(dt));
      fireballs.forEach(ball => ball.animation.update(dt));
      updateRocks(dt);
      if (stageIntroTimer === 0) transitionPhase = "none";
      return;
    }
    if (victory) {
      victoryTimer += dt;
      stageOutroTimer += dt;
      player.frameTimer += dt;
      if (player.frameTimer >= 0.18) {
        player.frame = (player.frame + 1) % 3;
        player.frameTimer -= 0.18;
      }
      monkeys.forEach(monkey => monkey.animation?.update(dt));
      dragons.forEach(dragon => dragon.animation?.update(dt));
      if (stageOutroTimer >= 2.15 && !stageTransitioning) advanceStage();
      return;
    }
    damageCooldown = Math.max(0, damageCooldown - dt);
    updateRocks(dt);
    if (player.damageTimer > 0) {
      player.damageTimer = Math.max(0, player.damageTimer - dt);
      const damping = Math.pow(0.06, dt);
      const moveX = player.knockbackX * dt;
      const moveY = player.knockbackY * dt;
      if (canStandAt(player.x + moveX, player.y)) player.x += moveX;
      if (canStandAt(player.x, player.y + moveY)) player.y += moveY;
      player.knockbackX *= damping;
      player.knockbackY *= damping;
      player.frameTimer += dt;
      if (player.frameTimer >= 0.13) {
        player.frame = (player.frame + 1) % 3;
        player.frameTimer -= 0.13;
      }
      updateCoinsAndGoal(dt);
      updateDoors(dt);
      monkeys.forEach(monkey => updateMonkey(monkey, dt));
      dragons.forEach(dragon => updateDragon(dragon, dt));
      updateFireballs(dt);
      return;
    }
    player.attackCooldown = Math.max(0, player.attackCooldown - dt);

    if (player.attacking) {
      player.attackTimer += dt;
      const progress = player.attackTimer / player.attackDuration;
      player.frame = Math.min(2, Math.floor(progress * 3));

      if (player.attackTimer >= player.attackDuration) {
        player.attacking = false;
        player.attackTimer = 0;
        player.frame = 0;
        status.textContent = "¡Sigue explorando!";
      }
    }

    let dx = 0;
    let dy = 0;
    if (keys.has("ArrowLeft") || keys.has("KeyA")) dx -= 1;
    if (keys.has("ArrowRight") || keys.has("KeyD")) dx += 1;
    if (keys.has("ArrowUp") || keys.has("KeyW")) dy -= 1;
    if (keys.has("ArrowDown") || keys.has("KeyS")) dy += 1;

    const length = Math.hypot(dx, dy);
    player.moving = length > 0 && !player.attacking;

    if (length > 0) {
      dx /= length;
      dy /= length;

      if (Math.abs(dx) > Math.abs(dy)) {
        player.direction = "side";
        player.facingLeft = dx < 0;
      } else {
        player.direction = dy < 0 ? "back" : "front";
      }

      if (!player.attacking) {
        const nextX = player.x + dx * player.speed * dt;
        const nextY = player.y + dy * player.speed * dt;

        // Colisión por ejes: permite deslizarse junto a los bordes
        // y cruzar el puente sin atravesar el agua.
        if (canStandAt(nextX, player.y)) player.x = nextX;
        if (canStandAt(player.x, nextY)) player.y = nextY;
      }
    }

    if (!player.attacking && player.moving) {
      player.frameTimer += dt;
      if (player.frameTimer >= 0.13) {
        player.frame = (player.frame + 1) % 3;
        player.frameTimer -= 0.13;
      }
    } else if (!player.attacking) {
      player.frame = 0;
      player.frameTimer = 0;
    }

    attackHitsRock();
    updateCoinsAndGoal(dt);
    updateDoors(dt);
    monkeys.forEach(monkey => updateMonkey(monkey, dt));
    dragons.forEach(dragon => updateDragon(dragon, dt));
    updateFireballs(dt);
  }

  function advanceStage() {
    stageTransitioning = true;
    if (currentStage >= 6) {
      stageTransitioning = false;
      gameFinished = true;
      victory = false;
      paused = false;
      keys.clear();
      setStatus("¡Fin del juego! Gracias por jugar.");
      return;
    }

    const nextStage = currentStage + 1;
    if (!STAGE_CONFIGS[nextStage]) {
      setStatus("¡Has completado todos los stages configurados!");
      return;
    }
    currentStage = nextStage;
    mapReady = false;
    loading.textContent = "Cargando stage " + currentStage + "...";
    loading.classList.remove("hidden");
    map.onload = () => {
      WORLD.width = map.naturalWidth;
      WORLD.height = map.naturalHeight;
      canvas.width = WORLD.width;
      canvas.height = WORLD.height;
      mapReady = true;
      configureLevelEntities(STAGE_CONFIGS[currentStage]);
      player.x = activeLevelConfig.playerStart[0];
      player.y = activeLevelConfig.playerStart[1];
      player.direction = "front";
      player.frame = 0;
      player.frameTimer = 0;
      playerHealth = 3;
      gameOver = false;
      player.damageTimer = 0;
      player.knockbackX = 0;
      player.knockbackY = 0;
      collectedCoins = 0;
      rocks.forEach(rock => { rock.state = "intact"; rock.animation.setAnimation("idle", true); });
      victory = false;
      victoryTimer = 0;
      transitionPhase = "intro";
      stageIntroTimer = 1.8;
      stageOutroTimer = 0;
      stageTransitioning = false;
      // Los límites y la distribución de objetos de los siguientes mapas
      // se definirán durante el diseño específico de cada stage.
      loading.classList.add("hidden");
      setStatus("Stage " + currentStage + " — ¡explora el nuevo mapa!");
    };
    map.onerror = () => {
      loading.textContent = "No se pudo cargar el stage " + currentStage + ".";
      setStatus("Error al cargar el siguiente stage.");
      stageTransitioning = false;
    };
    map.src = STAGE_CONFIGS[currentStage].map;
  }

  function render() {
    retryButton.hidden = !gameOver;
    pauseButton.hidden = gameFinished;
    playAgainButton.hidden = !gameFinished;
    if (!mapReady) return;
    ctx.clearRect(0, 0, WORLD.width, WORLD.height);
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(map, 0, 0, WORLD.width, WORLD.height);
    drawWorldObjects();
    drawPlayer();
    drawHud();
    if (transitionPhase === "outro" && victory) {
      const alpha = Math.min(0.82, stageOutroTimer / 1.1 * 0.82);
      ctx.save();
      ctx.fillStyle = "rgba(8, 20, 42, " + alpha + ")";
      ctx.fillRect(0, 0, WORLD.width, WORLD.height);
      ctx.globalAlpha = Math.min(1, stageOutroTimer / 0.35);
      ctx.textAlign = "center"; ctx.textBaseline = "middle"; ctx.fillStyle = "#ffe08a";
      ctx.font = "bold 64px Nunito, sans-serif";
      ctx.fillText("¡STAGE " + currentStage + " COMPLETADO!", WORLD.width / 2, WORLD.height / 2);
      ctx.restore();
    } else if (stageIntroTimer > 0) {
      const elapsed = 1.8 - stageIntroTimer;
      const alpha = Math.min(1, elapsed / 0.35, stageIntroTimer / 0.35);
      ctx.save();
      ctx.fillStyle = "rgba(8, 20, 42, " + (0.78 * alpha) + ")";
      ctx.fillRect(0, 0, WORLD.width, WORLD.height);
      ctx.globalAlpha = alpha; ctx.textAlign = "center"; ctx.textBaseline = "middle";
      ctx.fillStyle = "#ffe08a"; ctx.font = "bold 66px Nunito, sans-serif";
      ctx.fillText("STAGE " + currentStage, WORLD.width / 2, WORLD.height / 2 - 12);
      ctx.fillStyle = "#ffffff"; ctx.font = "bold 27px Nunito, sans-serif";
      ctx.fillText("¡Prepárate para explorar!", WORLD.width / 2, WORLD.height / 2 + 55);
      ctx.restore();
    }
    if (gameFinished) {
      ctx.save();
      ctx.fillStyle = "rgba(5, 17, 38, 0.88)";
      ctx.fillRect(0, 0, WORLD.width, WORLD.height);
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillStyle = "#ffe08a";
      ctx.font = "900 76px Nunito, sans-serif";
      ctx.shadowColor = "#8b4b12";
      ctx.shadowBlur = 12;
      ctx.fillText("¡FIN DEL JUEGO!", WORLD.width / 2, WORLD.height / 2 - 54);
      ctx.shadowBlur = 0;
      ctx.fillStyle = "#ffffff";
      ctx.font = "800 38px Nunito, sans-serif";
      ctx.fillText("¡Gracias por jugar!", WORLD.width / 2, WORLD.height / 2 + 28);
      ctx.restore();
    }
    if (paused) {
      ctx.save();
      ctx.fillStyle = "rgba(8, 20, 42, 0.72)";
      ctx.fillRect(0, 0, WORLD.width, WORLD.height);
      ctx.fillStyle = "#ffe08a";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.font = "bold 68px Nunito, sans-serif";
      ctx.fillText("JUEGO EN PAUSA", WORLD.width / 2, WORLD.height / 2 - 12);
      ctx.fillStyle = "#ffffff";
      ctx.font = "bold 25px Nunito, sans-serif";
      ctx.fillText("Pulsa P o Continuar para reanudar", WORLD.width / 2, WORLD.height / 2 + 52);
      ctx.restore();
    }
    if (gameOver) {
      ctx.save();
      ctx.fillStyle = "rgba(12, 20, 35, 0.72)";
      ctx.fillRect(0, 0, WORLD.width, WORLD.height);
      ctx.fillStyle = "#ffffff";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.font = "bold 58px Nunito, sans-serif";
      ctx.fillText("¡SIN VIDAS!", WORLD.width / 2, WORLD.height / 2 - 18);
      ctx.font = "bold 25px Nunito, sans-serif";
      ctx.fillText("Recarga el nivel para volver a intentarlo", WORLD.width / 2, WORLD.height / 2 + 42);
      ctx.restore();
    }
  }

  function loop(timestamp) {
    const dt = Math.min((timestamp - lastTime) / 1000 || 0, 0.033);
    lastTime = timestamp;
    update(dt);
    render();
    requestAnimationFrame(loop);
  }

  function setPaused(value) {
    paused = Boolean(value);
    pauseButton.textContent = paused ? "▶ Continuar" : "Ⅱ Pausar";
    pauseButton.setAttribute("aria-pressed", String(paused));
    if (paused) keys.clear();
    lastTime = 0;
  }

  function restartEntireGame() {
    currentStage = 1;
    gameFinished = false;
    gameOver = false;
    victory = false;
    stageTransitioning = true;
    paused = false;
    keys.clear();
    pauseButton.hidden = false;
    playAgainButton.hidden = true;
    retryButton.hidden = true;
    loading.textContent = "Preparando una nueva aventura...";
    loading.classList.remove("hidden");
    mapReady = false;
    map.onload = () => {
      WORLD.width = map.naturalWidth;
      WORLD.height = map.naturalHeight;
      canvas.width = WORLD.width;
      canvas.height = WORLD.height;
      mapReady = true;
      configureLevelEntities(STAGE_CONFIGS[1]);
      player.x = activeLevelConfig.playerStart[0];
      player.y = activeLevelConfig.playerStart[1];
      player.direction = "front";
      player.facingLeft = false;
      player.moving = false;
      player.frame = 0;
      player.frameTimer = 0;
      player.attacking = false;
      player.attackTimer = 0;
      player.attackCooldown = 0;
      player.damageTimer = 0;
      player.knockbackX = 0;
      player.knockbackY = 0;
      playerHealth = 3;
      damageCooldown = 0;
      collectedCoins = 0;
      victory = false;
      gameOver = false;
      gameFinished = false;
      victoryTimer = 0;
      stageTransitioning = false;
      stageIntroTimer = 1.8;
      stageOutroTimer = 0;
      transitionPhase = "intro";
      setPaused(false);
      loading.classList.add("hidden");
      setStatus("¡Comienza una nueva aventura!");
      lastTime = 0;
    };
    map.onerror = () => {
      loading.textContent = "No se pudo cargar el nivel 1.";
      setStatus("Error al reiniciar el juego.");
      stageTransitioning = false;
    };
    map.src = STAGE_CONFIGS[1].map;
    lastTime = 0;
  }

  function restartCurrentLevel() {
    if (!activeLevelConfig) return;
    configureLevelEntities(activeLevelConfig);
    player.x = activeLevelConfig.playerStart[0];
    player.y = activeLevelConfig.playerStart[1];
    player.direction = "front";
    player.facingLeft = false;
    player.moving = false;
    player.frame = 0;
    player.frameTimer = 0;
    player.attacking = false;
    player.attackTimer = 0;
    player.attackCooldown = 0;
    player.damageTimer = 0;
    player.knockbackX = 0;
    player.knockbackY = 0;
    playerHealth = 3;
    damageCooldown = 0;
    collectedCoins = 0;
    victory = false;
    gameOver = false;
    victoryTimer = 0;
    stageTransitioning = false;
    stageIntroTimer = 0;
    stageOutroTimer = 0;
    transitionPhase = "none";
    setPaused(false);
    setStatus("Nivel " + currentStage + " reiniciado. ¡Buena suerte!");
    lastTime = 0;
  }

  pauseButton.addEventListener("click", () => setPaused(!paused));
  retryButton.addEventListener("click", restartCurrentLevel);
  playAgainButton.addEventListener("click", restartEntireGame);

  document.addEventListener("keydown", event => {
    const key = event.code;
    if (key === "KeyP" || key === "Escape") {
      event.preventDefault();
      if (!victory && !gameOver) setPaused(!paused);
      return;
    }
    if (["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "Space"].includes(key)) {
      event.preventDefault();
    }

    if (paused) return;
    if (!keys.has(key) && (key === "Space" || key === "KeyX") && !victory) {
      startAttack();
    }
    if (!keys.has(key) && (key === "KeyE" || key === "Enter") && !victory && (currentStage === 5 || currentStage === 6)) {
      openNearbyChest();
    }
    keys.add(key);
  });

  document.addEventListener("keyup", event => keys.delete(event.code));
  window.addEventListener("blur", () => keys.clear());

  map.onload = () => {
    WORLD.width = map.naturalWidth;
    WORLD.height = map.naturalHeight;
    canvas.width = WORLD.width;
    canvas.height = WORLD.height;
    mapReady = true;
    tryStartGame();
  };


  function tryStartGame() {
    if (!mapReady || !spriteReady || !spritesReady || !doorAssetsReady || window.__gameLoopStarted) return;
    window.__gameLoopStarted = true;
    loading.classList.add("hidden");
    requestAnimationFrame(loop);
  }

  GameSprites.ready.then(() => {
    configureLevelEntities(STAGE_CONFIGS[1]);
    spritesReady = true;
    tryStartGame();
  }).catch(error => {
    console.error(error);
    loading.textContent = "No se pudieron cargar las animaciones del nivel.";
  });

  map.onerror = () => {
    loading.textContent = "No se pudo cargar images/stages/stage 1.png";
  };

  spriteSheet.onload = () => { prepareSpriteFrames(); spriteReady = true; tryStartGame(); };
  spriteSheet.onerror = () => {
    status.textContent = "No se pudo cargar el sprite del jugador.";
  };
})();