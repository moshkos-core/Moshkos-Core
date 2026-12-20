/**
 * PONG GALAXY
 */
window.loadPong = function (el, autoStart = true) {
    if (!document.getElementById('game-theme-css')) {
        const basePath = window.location.pathname.includes('/pages/') ? '../' : './';
        const link = document.createElement('link');
        link.id = 'game-theme-css'; link.rel = 'stylesheet';
        link.href = basePath + 'design/game-theme.css';
        document.head.appendChild(link);
    }
    el.innerHTML = `
        <div class="game-wrapper">
            <div class="game-title-label">🎾 BEER PONG GALAXY — Master the neon cosmic bounce!</div>
            <div class="game-hud">
                <div class="game-hud-stat">SCORE: <span id="pong-score">0</span></div>
                <div class="game-hud-hint">A / D — LEFT / RIGHT</div>
            </div>
            <div class="game-canvas-wrap">
                <canvas id="pong-canvas" width="400" height="500" style="cursor: none;"></canvas>
                <div class="game-scanlines"></div>
            </div>
            <div class="game-controls">
                <button id="restartPong" class="btn btn-primary">RESTART</button>
                <button class="btn btn-secondary" onclick="window.loadGame(null)">CLOSE</button>
            </div>
        </div>`;

    const canvas = document.getElementById('pong-canvas');
    if (!canvas) return;
    const ctx = canvas.getContext('2d');

    let ball, paddle, score, gameLoop;
    let keys = { left: false, right: false };
    let isGameOver = false;

    function reset() {
        if (window.cancelGameCountdown) window.cancelGameCountdown();
        ball = { x: 200, y: 150, vx: (Math.random() > 0.5 ? 1 : -1) * 4.2, vy: 4.5, w: 12, h: 12 };
        paddle = { x: 150, y: 460, w: 100, h: 15 };
        score = 0;
        particles = [];
        isGameOver = false;
        keys = { left: false, right: false };
        updateScore();
        if (gameLoop) clearInterval(gameLoop);
        gameLoop = setInterval(update, 1000 / 60);
    }

    function updateScore() {
        const sEl = document.getElementById('pong-score');
        if (sEl) sEl.textContent = score;
    }

    function update() {
        if (isGameOver) return;

        if (keys.left) paddle.x = Math.max(0, paddle.x - 8);
        if (keys.right) paddle.x = Math.min(canvas.width - paddle.w, paddle.x + 8);

        ball.x += ball.vx;
        ball.y += ball.vy;

        if (ball.x <= 0) {
            ball.x = 0;
            ball.vx = Math.abs(ball.vx);
            createExplosion(ball.x + ball.w / 2, ball.y + ball.h / 2, '#c084fc');
        } else if (ball.x + ball.w >= canvas.width) {
            ball.x = canvas.width - ball.w;
            ball.vx = -Math.abs(ball.vx);
            createExplosion(ball.x + ball.w / 2, ball.y + ball.h / 2, '#c084fc');
        }
        if (ball.y <= 0) {
            ball.y = 0;
            ball.vy = Math.abs(ball.vy);
            createExplosion(ball.x + ball.w / 2, ball.y + ball.h / 2, '#c084fc');
        }

        // Paddle collision with anti-tunneling position push & angle control
        if (ball.vy > 0 &&
            ball.y + ball.h >= paddle.y &&
            ball.y <= paddle.y + paddle.h &&
            ball.x + ball.w >= paddle.x &&
            ball.x <= paddle.x + paddle.w) {
            ball.y = paddle.y - ball.h;
            const ballCenter = ball.x + ball.w / 2;
            const paddleCenter = paddle.x + paddle.w / 2;
            const hitOffset = Math.max(-1, Math.min(1, (ballCenter - paddleCenter) / (paddle.w / 2)));

            const currentSpeed = Math.min(11.5, Math.hypot(ball.vx, ball.vy) * 1.04);
            const bounceAngle = hitOffset * (Math.PI / 3); // up to 60 deg
            ball.vx = Math.sin(bounceAngle) * currentSpeed;
            ball.vy = -Math.cos(bounceAngle) * currentSpeed;

            score++;
            updateScore();
            createExplosion(ballCenter, paddle.y, '#00ffff');
        }

        if (ball.y > canvas.height) {
            isGameOver = true;
            clearInterval(gameLoop);
            gameLoop = null;
            draw();
            return;
        }

        for (let i = particles.length - 1; i >= 0; i--) {
            const p = particles[i];
            p.x += p.vx;
            p.y += p.vy;
            p.life -= 0.025;
            if (p.life <= 0) particles.splice(i, 1);
        }

        draw();
    }

    let particles = [];
    function createExplosion(x, y, color) {
        for (let i = 0; i < 8; i++) {
            particles.push({
                x, y,
                vx: (Math.random() - 0.5) * 6,
                vy: (Math.random() - 0.5) * 6,
                life: 1,
                color
            });
        }
    }

    function draw() {
        ctx.clearRect(0, 0, canvas.width, canvas.height);

        // Neo-Grid Floor
        ctx.strokeStyle = 'rgba(139, 92, 246, 0.2)';
        ctx.lineWidth = 1;
        for (let i = -5; i <= 15; i++) {
            ctx.beginPath();
            ctx.moveTo(200 + i * 40, 0);
            ctx.lineTo(200 + i * 150, 500);
            ctx.stroke();
        }
        const offset = (Date.now() * 0.1) % 50;
        for (let i = 0; i < 10; i++) {
            const y = i * 50 + offset;
            ctx.beginPath();
            ctx.moveTo(0, y);
            ctx.lineTo(400, y);
            ctx.stroke();
        }

        // Starfield
        ctx.fillStyle = 'rgba(255,255,255,0.1)';
        for (let i = 0; i < 15; i++) {
            const x = (i * 153) % 400;
            const y = (i * 277 + Date.now() / 30) % 500;
            ctx.fillRect(x, y, 2, 2);
        }

        // Draw Particles
        particles.forEach(p => {
            ctx.globalAlpha = p.life;
            ctx.fillStyle = p.color;
            ctx.fillRect(p.x, p.y, 3, 3);
        });
        ctx.globalAlpha = 1;

        // Draw Paddle (Neon Vector style)
        ctx.save();
        ctx.shadowBlur = 15;
        ctx.shadowColor = '#00ffff';
        ctx.strokeStyle = '#fff';
        ctx.lineWidth = 2;
        ctx.strokeRect(paddle.x, paddle.y, paddle.w, paddle.h);
        ctx.fillStyle = 'rgba(0, 255, 255, 0.2)';
        ctx.fillRect(paddle.x, paddle.y, paddle.w, paddle.h);

        ctx.strokeStyle = '#00ffff';
        ctx.lineWidth = 1;
        ctx.strokeRect(paddle.x + 3, paddle.y + 3, paddle.w - 6, paddle.h - 6);
        ctx.restore();

        // Draw Ball (Glowing Core)
        ctx.save();
        ctx.shadowBlur = 20;
        ctx.shadowColor = '#ff00ea';
        ctx.fillStyle = '#fff';
        ctx.beginPath();
        ctx.arc(ball.x + ball.w / 2, ball.y + ball.h / 2, ball.w / 2, 0, Math.PI * 2);
        ctx.fill();

        ctx.strokeStyle = '#ff00ea';
        ctx.lineWidth = 2;
        ctx.stroke();
        ctx.restore();

        if (isGameOver) {
            ctx.fillStyle = 'rgba(0,0,0,0.85)';
            ctx.fillRect(0, 0, 400, 500);
            ctx.fillStyle = '#c084fc';
            ctx.font = 'bold 45px Cinzel';
            ctx.textAlign = 'center';
            ctx.fillText('MISSION FAILED', 200, 220);
            ctx.fillStyle = '#e2e8f0';
            ctx.font = '18px Cinzel';
            ctx.fillText(`SCORE: ${score}`, 200, 270);
            ctx.fillText('RESTART TO CONTINUE', 200, 320);
        }
    }

    const keyHandler = (e) => {
        const state = (e.type === 'keydown');
        const key = e.key.toLowerCase();
        if (key === 'arrowleft' || key === 'a') keys.left = state;
        if (key === 'arrowright' || key === 'd') keys.right = state;
        if (['arrowleft', 'arrowright', 'a', 'd'].includes(key)) e.preventDefault();
    };

    const movePaddleTo = (clientX) => {
        if (!paddle || isGameOver) return;
        const rect = canvas.getBoundingClientRect();
        const scaleX = canvas.width / rect.width;
        const x = (clientX - rect.left) * scaleX - paddle.w / 2;
        paddle.x = Math.max(0, Math.min(canvas.width - paddle.w, x));
    };

    const onMouseMove = (e) => movePaddleTo(e.clientX);
    const onTouchMove = (e) => {
        if (e.touches && e.touches.length > 0) movePaddleTo(e.touches[0].clientX);
    };

    window.addEventListener('keydown', keyHandler);
    window.addEventListener('keyup', keyHandler);
    canvas.addEventListener('mousemove', onMouseMove);
    canvas.addEventListener('touchmove', onTouchMove, { passive: true });
    document.getElementById('restartPong').onclick = reset;

    window._activeGameCleanup = () => {
        if (gameLoop) clearInterval(gameLoop);
        window.removeEventListener('keydown', keyHandler);
        window.removeEventListener('keyup', keyHandler);
        canvas.removeEventListener('mousemove', onMouseMove);
        canvas.removeEventListener('touchmove', onTouchMove);
    };

    if (autoStart) {
        if (typeof window.showGameCountdown === 'function') {
            window.showGameCountdown(el, reset);
        } else {
            reset();
        }
    }
};
