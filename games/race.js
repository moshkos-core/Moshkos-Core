/**
 * DRAGON WING RACE
 */
window.loadRace = function (el, autoStart = true) {
    if (!document.getElementById('game-theme-css')) {
        const basePath = window.location.pathname.includes('/pages/') ? '../' : './';
        const link = document.createElement('link');
        link.id = 'game-theme-css'; link.rel = 'stylesheet';
        link.href = basePath + 'design/game-theme.css';
        document.head.appendChild(link);
    }
    el.innerHTML = `
        <div class="game-wrapper">
            <div class="game-title-label">🏎️ DRAGON WING RACE — High-speed synthwave vector racing!</div>
            <div class="game-hud">
                <div class="game-hud-stat">SCORE: <span id="race-score">0</span></div>
                <div class="game-hud-hint">← → ARROW KEYS</div>
            </div>
            <div class="game-canvas-wrap">
                <canvas id="race-canvas" width="400" height="500"></canvas>
                <div class="game-scanlines"></div>
            </div>
            <div class="game-controls">
                <button id="restartRace" class="btn btn-primary">RESTART</button>
                <button class="btn btn-secondary" onclick="window.loadGame(null)">CLOSE</button>
            </div>
        </div>`;

    const canvas = document.getElementById('race-canvas');
    if (!canvas) return;
    const ctx = canvas.getContext('2d');

    const LANES = [72, 180, 288];
    let player, playerLane, obstacles, score, gameLoop, speed;
    let gameOver = false;

    const drawCar = (x, y, color, isPlayer = false) => {
        ctx.save();
        ctx.shadowBlur = 12;
        ctx.shadowColor = color;

        // Classic Wedge Body
        ctx.strokeStyle = '#fff';
        ctx.lineWidth = 2;
        ctx.fillStyle = '#000';
        ctx.beginPath();
        ctx.moveTo(x + 20, y);
        ctx.lineTo(x + 35, y + 45);
        ctx.lineTo(x + 35, y + 55);
        ctx.lineTo(x + 5, y + 55);
        ctx.lineTo(x + 5, y + 45);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();

        // Cockpit
        ctx.strokeStyle = color;
        ctx.strokeRect(x + 16, y + 25, 8, 12);

        // Spoiler
        ctx.fillStyle = color;
        ctx.fillRect(x + 2, y + 50, 36, 5);

        // Tires
        const dt = (tx, ty, tw, th) => {
            ctx.fillStyle = '#000';
            ctx.fillRect(tx, ty, tw, th);
            ctx.strokeStyle = color;
            ctx.strokeRect(tx, ty, tw, th);
        };
        dt(x - 6, y + 8, 8, 14); dt(x + 38, y + 8, 8, 14);
        dt(x - 8, y + 40, 10, 18); dt(x + 38, y + 40, 10, 18);

        // Pilot
        ctx.font = '22px Arial';
        ctx.textAlign = 'center';
        ctx.shadowBlur = 0;
        ctx.fillText(isPlayer ? '🐲' : '🤖', x + 20, y + 36);
        ctx.restore();
    };

    function reset() {
        if (window.cancelGameCountdown) window.cancelGameCountdown();
        playerLane = 1;
        player = { x: LANES[playerLane], y: 400, w: 40, h: 60 };
        obstacles = [];
        score = 0;
        speed = 5;
        gameOver = false;
        const sEl = document.getElementById('race-score');
        if (sEl) sEl.textContent = '0';
        if (gameLoop) clearInterval(gameLoop);
        gameLoop = setInterval(update, 1000 / 60);
    }

    function update() {
        if (gameOver) return;

        score++;
        if (score % 200 === 0 && speed < 11) speed += 0.5;

        // Smooth lane interpolation
        const targetX = LANES[playerLane];
        player.x += (targetX - player.x) * 0.32;

        // Spawn Enemies fairly (never blocking all 3 lanes, and maintaining vertical clearance)
        const highestY = obstacles.reduce((minY, o) => Math.min(minY, o.y), 999);
        if (highestY > 140 && Math.random() < 0.045) {
            const laneIndices = [0, 1, 2].sort(() => Math.random() - 0.5);
            const count = Math.random() < 0.35 ? 2 : 1; // At most 2 lanes occupied in a row
            const rowSpeed = 3.5 + Math.random() * 1.5;
            for (let i = 0; i < count; i++) {
                obstacles.push({
                    x: LANES[laneIndices[i]],
                    y: -90,
                    w: 40,
                    h: 60,
                    color: ['#c084fc', '#00ff00', '#ffff00'][Math.floor(Math.random() * 3)],
                    speed: rowSpeed
                });
            }
        }

        // Move Enemies
        obstacles.forEach(o => o.y += o.speed + (speed * 0.5));
        obstacles = obstacles.filter(o => o.y < 600);

        // Score Update
        const sEl = document.getElementById('race-score');
        if (sEl) sEl.textContent = Math.floor(score / 10);

        // Collisions
        const crash = obstacles.some(o =>
            player.x + 4 < o.x + o.w &&
            player.x + player.w - 4 > o.x &&
            player.y + 4 < o.y + o.h &&
            player.y + player.h - 4 > o.y
        );

        if (crash) {
            gameOver = true;
            clearInterval(gameLoop);
            gameLoop = null;
            draw();
            return;
        }

        draw();
    }

    function draw() {
        ctx.clearRect(0, 0, 400, 500);

        // Neo-Grid Floor
        ctx.strokeStyle = 'rgba(139, 92, 246, 0.2)';
        ctx.lineWidth = 1;
        for (let i = -5; i <= 15; i++) {
            ctx.beginPath();
            ctx.moveTo(200 + i * 80, 0);
            ctx.lineTo(200 + i * 300, 500);
            ctx.stroke();
        }
        const offset = (Date.now() * 0.2) % 100;
        for (let i = 0; i < 10; i++) {
            const y = i * 100 + offset;
            ctx.beginPath();
            ctx.moveTo(0, y);
            ctx.lineTo(400, y);
            ctx.stroke();
        }

        // Borders
        ctx.shadowBlur = 10;
        ctx.shadowColor = '#6366f1';
        ctx.strokeStyle = '#6366f1';
        ctx.lineWidth = 4;
        ctx.strokeRect(40, 0, 320, 500);
        ctx.shadowBlur = 0;

        // Draw Entities
        obstacles.forEach(o => drawCar(o.x, o.y, o.color, false));
        drawCar(player.x, player.y, '#00ffff', true);

        if (gameOver) {
            ctx.fillStyle = 'rgba(0,0,0,0.8)';
            ctx.fillRect(0, 0, 400, 500);
            ctx.fillStyle = '#c084fc';
            ctx.font = 'bold 40px Cinzel';
            ctx.textAlign = 'center';
            ctx.fillText('CRASHED!', 200, 240);
            ctx.fillStyle = '#e2e8f0';
            ctx.font = '16px Cinzel';
            ctx.fillText('PRESS RESTART TO RE-ENLIST', 200, 290);
        }
    }

    const onKey = (e) => {
        if (gameOver || e.repeat) return;
        const key = e.key.toLowerCase();
        if (key === 'arrowleft' || key === 'a') {
            e.preventDefault();
            playerLane = Math.max(0, playerLane - 1);
        } else if (key === 'arrowright' || key === 'd') {
            e.preventDefault();
            playerLane = Math.min(2, playerLane + 1);
        }
    };

    const onPointerDown = (e) => {
        if (gameOver) return;
        const rect = canvas.getBoundingClientRect();
        const x = e.clientX - rect.left;
        if (x < rect.width / 2) {
            playerLane = Math.max(0, playerLane - 1);
        } else {
            playerLane = Math.min(2, playerLane + 1);
        }
    };

    window.addEventListener('keydown', onKey);
    canvas.addEventListener('pointerdown', onPointerDown);
    document.getElementById('restartRace').onclick = reset;

    window._activeGameCleanup = () => {
        if (gameLoop) clearInterval(gameLoop);
        window.removeEventListener('keydown', onKey);
        canvas.removeEventListener('pointerdown', onPointerDown);
    };

    if (autoStart) {
        if (typeof window.showGameCountdown === 'function') {
            window.showGameCountdown(el, reset);
        } else {
            reset();
        }
    }
};
