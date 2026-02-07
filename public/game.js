// Game State
let ws;
let playerIndex;
let roomCode;

// Ship placement state
const shipSizes = [4, 3, 2];
const shipNames = ['Battleship', 'Cruiser', 'Destroyer'];
let currentShipIndex = 0;
let isHorizontal = true;
let placedShips = [];
let myBoard = Array(8).fill(null).map(() => Array(8).fill(0));

// Battle state
let myTurn = false;
let attackedCells = [];

// RPS state
let firstAttacker = null;
const rpsIcons = {
    rock: '🪨',
    paper: '📄',
    scissors: '✂️'
};

// DOM Elements
const screens = {
    join: document.getElementById('join-screen'),
    waiting: document.getElementById('waiting-screen'),
    rps: document.getElementById('rps-screen'),
    placement: document.getElementById('placement-screen'),
    battle: document.getElementById('battle-screen'),
    gameover: document.getElementById('gameover-screen')
};

// Initialize
document.addEventListener('DOMContentLoaded', () => {
    setupEventListeners();
    createGrid('placement-grid', handlePlacementClick, handlePlacementHover);
});

function setupEventListeners() {
    document.getElementById('join-btn').addEventListener('click', joinGame);
    document.getElementById('room-code').addEventListener('keypress', (e) => {
        if (e.key === 'Enter') joinGame();
    });
    document.getElementById('confirm-placement').addEventListener('click', confirmPlacement);
    document.getElementById('reset-placement').addEventListener('click', resetPlacement);
    document.getElementById('rotate-btn').addEventListener('click', toggleRotation);
    document.getElementById('play-again').addEventListener('click', () => location.reload());

    // RPS button listeners
    document.querySelectorAll('.rps-btn').forEach(btn => {
        btn.addEventListener('click', () => handleRPSChoice(btn.dataset.choice));
    });

    // Rotate ship with R key
    document.addEventListener('keydown', (e) => {
        if (e.key === 'r' || e.key === 'R') {
            toggleRotation();
        }
    });
}

function showScreen(screenName) {
    Object.values(screens).forEach(screen => screen.classList.add('hidden'));
    screens[screenName].classList.remove('hidden');
}

function createGrid(gridId, clickHandler, hoverHandler) {
    const grid = document.getElementById(gridId);
    grid.innerHTML = '';

    for (let y = 0; y < 8; y++) {
        for (let x = 0; x < 8; x++) {
            const cell = document.createElement('div');
            cell.className = 'cell';
            cell.dataset.x = x;
            cell.dataset.y = y;

            if (clickHandler) {
                cell.addEventListener('click', () => clickHandler(x, y));
            }
            if (hoverHandler) {
                cell.addEventListener('mouseenter', () => hoverHandler(x, y));
                cell.addEventListener('mouseleave', clearPreview);
            }

            grid.appendChild(cell);
        }
    }
}

// WebSocket Connection
function joinGame() {
    roomCode = document.getElementById('room-code').value;

    if (!/^\d{4}$/.test(roomCode)) {
        document.getElementById('join-error').textContent = 'Please enter a 4-digit code';
        return;
    }

    const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    ws = new WebSocket(`${protocol}//${window.location.host}`);

    ws.onopen = () => {
        ws.send(JSON.stringify({ type: 'join', roomCode }));
    };

    ws.onmessage = (event) => {
        const data = JSON.parse(event.data);
        handleServerMessage(data);
    };

    ws.onerror = () => {
        document.getElementById('join-error').textContent = 'Connection error. Please try again.';
    };

    ws.onclose = () => {
        console.log('Connection closed');
    };
}

function handleServerMessage(data) {
    switch (data.type) {
        case 'joined':
            playerIndex = data.playerIndex;
            document.getElementById('display-room-code').textContent = data.roomCode;
            showScreen('waiting');
            break;

        case 'waiting':
            showScreen('waiting');
            break;

        case 'rps_start':
            playerIndex = data.playerIndex;
            showScreen('rps');
            resetRPSScreen();
            break;

        case 'rps_chosen':
            // Show waiting status
            document.getElementById('rps-choices').classList.add('hidden');
            document.getElementById('rps-status').classList.remove('hidden');
            break;

        case 'rps_waiting':
            document.getElementById('rps-choices').classList.add('hidden');
            document.getElementById('rps-status').classList.remove('hidden');
            break;

        case 'rps_result':
            handleRPSResult(data);
            break;

        case 'placement_start':
            firstAttacker = data.firstAttacker;
            document.getElementById('player-number').textContent = playerIndex + 1;
            document.getElementById('first-attacker-info').textContent =
                firstAttacker === playerIndex ? 'You attack first!' : 'Enemy attacks first';
            document.getElementById('first-attacker-info').style.color =
                firstAttacker === playerIndex ? '#2ecc71' : '#e74c3c';
            updateShipIndicators();
            showScreen('placement');
            break;

        case 'ships_placed':
            // Waiting for opponent
            break;

        case 'waiting_opponent':
            document.getElementById('confirm-placement').textContent = 'WAITING FOR OPPONENT...';
            document.getElementById('confirm-placement').disabled = true;
            break;

        case 'battle_start':
            myTurn = data.yourTurn;
            setupBattleScreen();
            showScreen('battle');
            updateTurnIndicator();
            break;

        case 'attack_result':
            handleAttackResult(data);
            break;

        case 'opponent_disconnected':
            alert('Opponent disconnected!');
            location.reload();
            break;

        case 'error':
            alert(data.message);
            break;
    }
}

// Ship Placement
function handlePlacementClick(x, y) {
    if (currentShipIndex >= shipSizes.length) return;

    const size = shipSizes[currentShipIndex];

    if (!canPlaceShip(x, y, size, isHorizontal)) return;

    // Place the ship
    placeShip(x, y, size, isHorizontal);

    placedShips.push({
        x, y,
        size,
        horizontal: isHorizontal
    });

    // Mark ship indicator as placed
    document.querySelectorAll('.ship-indicator')[currentShipIndex].classList.add('placed');
    document.querySelectorAll('.ship-indicator')[currentShipIndex].classList.remove('active');

    currentShipIndex++;

    if (currentShipIndex < shipSizes.length) {
        document.querySelectorAll('.ship-indicator')[currentShipIndex].classList.add('active');
        document.getElementById('current-ship').textContent =
            `${shipNames[currentShipIndex]} (${shipSizes[currentShipIndex]} cells)`;
    } else {
        document.getElementById('current-ship').textContent = 'All ships placed!';
        document.getElementById('confirm-placement').disabled = false;
    }
}

function handlePlacementHover(x, y) {
    if (currentShipIndex >= shipSizes.length) return;

    clearPreview();
    const size = shipSizes[currentShipIndex];
    const valid = canPlaceShip(x, y, size, isHorizontal);

    for (let i = 0; i < size; i++) {
        const cx = isHorizontal ? x + i : x;
        const cy = isHorizontal ? y : y + i;

        if (cx < 8 && cy < 8) {
            const cell = getCell('placement-grid', cx, cy);
            if (cell && !cell.classList.contains('ship')) {
                cell.classList.add('preview');
                if (!valid) cell.classList.add('invalid');
            }
        }
    }
}

function clearPreview() {
    document.querySelectorAll('.cell.preview').forEach(cell => {
        cell.classList.remove('preview', 'invalid');
    });
}

function canPlaceShip(x, y, size, horizontal) {
    for (let i = 0; i < size; i++) {
        const cx = horizontal ? x + i : x;
        const cy = horizontal ? y : y + i;

        if (cx >= 8 || cy >= 8) return false;
        if (myBoard[cy][cx] !== 0) return false;
    }
    return true;
}

function placeShip(x, y, size, horizontal) {
    for (let i = 0; i < size; i++) {
        const cx = horizontal ? x + i : x;
        const cy = horizontal ? y : y + i;

        myBoard[cy][cx] = currentShipIndex + 1;
        const cell = getCell('placement-grid', cx, cy);
        if (cell) cell.classList.add('ship');
    }
}

function updateShipIndicators() {
    document.querySelectorAll('.ship-indicator')[0].classList.add('active');
}

function resetPlacement() {
    // Reset state
    currentShipIndex = 0;
    placedShips = [];
    myBoard = Array(8).fill(null).map(() => Array(8).fill(0));
    isHorizontal = true;

    // Reset UI
    document.querySelectorAll('.ship-indicator').forEach((ind, idx) => {
        ind.classList.remove('placed', 'active');
        if (idx === 0) ind.classList.add('active');
    });

    document.querySelectorAll('#placement-grid .cell').forEach(cell => {
        cell.classList.remove('ship', 'preview', 'invalid');
    });

    document.getElementById('current-ship').textContent = `${shipNames[0]} (${shipSizes[0]} cells)`;
    document.getElementById('orientation').textContent = 'Horizontal';
    document.getElementById('confirm-placement').disabled = true;
}

function confirmPlacement() {
    if (placedShips.length !== 3) return;

    ws.send(JSON.stringify({
        type: 'place_ships',
        ships: placedShips
    }));

    document.getElementById('confirm-placement').textContent = 'WAITING FOR OPPONENT...';
    document.getElementById('confirm-placement').disabled = true;
    document.getElementById('reset-placement').disabled = true;
}

// Battle Phase
function setupBattleScreen() {
    // Create your grid (smaller, shows your ships)
    const yourGrid = document.getElementById('your-grid');
    yourGrid.innerHTML = '';

    for (let y = 0; y < 8; y++) {
        for (let x = 0; x < 8; x++) {
            const cell = document.createElement('div');
            cell.className = 'cell';
            cell.dataset.x = x;
            cell.dataset.y = y;
            if (myBoard[y][x] > 0) {
                cell.classList.add('ship');
            }
            yourGrid.appendChild(cell);
        }
    }

    // Create enemy grid (clickable)
    const enemyGrid = document.getElementById('enemy-grid');
    enemyGrid.innerHTML = '';

    for (let y = 0; y < 8; y++) {
        for (let x = 0; x < 8; x++) {
            const cell = document.createElement('div');
            cell.className = 'cell';
            cell.dataset.x = x;
            cell.dataset.y = y;
            cell.addEventListener('click', () => handleAttack(x, y));
            enemyGrid.appendChild(cell);
        }
    }
}

function handleAttack(x, y) {
    if (!myTurn) {
        addLog('Wait for your turn!');
        return;
    }

    const cellKey = `${x},${y}`;
    if (attackedCells.includes(cellKey)) {
        addLog('Already attacked this cell!');
        return;
    }

    ws.send(JSON.stringify({
        type: 'attack',
        x, y
    }));
}

function handleAttackResult(data) {
    const { x, y, hit, sunk, sunkShip, attacker, nextTurn, winner } = data;

    if (attacker === playerIndex) {
        // I attacked
        const cell = getCell('enemy-grid', x, y);
        if (cell) {
            cell.classList.add(hit ? 'hit' : 'miss');
            if (sunk) {
                markSunkShip('enemy-grid', sunkShip);
            }
        }
        attackedCells.push(`${x},${y}`);

        if (hit) {
            addLog(`HIT at (${x + 1}, ${y + 1})!` + (sunk ? ' Ship sunk!' : ''));
        } else {
            addLog(`Miss at (${x + 1}, ${y + 1})`);
        }
    } else {
        // I was attacked
        const cell = getCell('your-grid', x, y);
        if (cell) {
            cell.classList.add(hit ? 'hit' : 'miss');
            if (sunk) {
                markSunkShip('your-grid', sunkShip);
            }
        }

        if (hit) {
            addLog(`Enemy hit you at (${x + 1}, ${y + 1})!` + (sunk ? ' Your ship was sunk!' : ''));
        } else {
            addLog(`Enemy missed at (${x + 1}, ${y + 1})`);
        }
    }

    if (winner !== null) {
        showGameOver(winner === playerIndex);
    } else {
        myTurn = nextTurn === playerIndex;
        updateTurnIndicator();
    }
}

function markSunkShip(gridId, ship) {
    for (let i = 0; i < ship.size; i++) {
        const x = ship.horizontal ? ship.x + i : ship.x;
        const y = ship.horizontal ? ship.y : ship.y + i;
        const cell = getCell(gridId, x, y);
        if (cell) {
            cell.classList.add('sunk');
        }
    }
}

function updateTurnIndicator() {
    const indicator = document.getElementById('turn-indicator');
    if (myTurn) {
        indicator.textContent = 'YOUR TURN - Fire at enemy!';
        indicator.classList.add('your-turn');
    } else {
        indicator.textContent = 'ENEMY\'S TURN - Wait...';
        indicator.classList.remove('your-turn');
    }
}

function addLog(message) {
    const log = document.getElementById('game-log');
    const p = document.createElement('p');
    p.textContent = message;
    log.insertBefore(p, log.firstChild);
}

function showGameOver(won) {
    const resultText = document.getElementById('result-text');
    const resultMessage = document.getElementById('result-message');

    if (won) {
        resultText.textContent = 'VICTORY!';
        resultText.className = 'victory';
        resultMessage.textContent = 'You destroyed all enemy ships!';
    } else {
        resultText.textContent = 'DEFEAT';
        resultText.className = 'defeat';
        resultMessage.textContent = 'Your fleet has been destroyed.';
    }

    showScreen('gameover');
}

// Rock Paper Scissors
function handleRPSChoice(choice) {
    // Disable all buttons
    document.querySelectorAll('.rps-btn').forEach(btn => {
        btn.disabled = true;
        if (btn.dataset.choice === choice) {
            btn.classList.add('selected');
        }
    });

    ws.send(JSON.stringify({
        type: 'rps_choice',
        choice
    }));
}

function handleRPSResult(data) {
    const { yourChoice, opponentChoice, result, firstAttacker: winner } = data;

    // Hide status, show result
    document.getElementById('rps-status').classList.add('hidden');
    document.getElementById('rps-choices').classList.add('hidden');
    document.getElementById('rps-result').classList.remove('hidden');

    // Display choices
    document.getElementById('your-rps-choice').textContent = rpsIcons[yourChoice];
    document.getElementById('opponent-rps-choice').textContent = rpsIcons[opponentChoice];

    const resultText = document.getElementById('rps-result-text');

    if (result === 'draw') {
        resultText.textContent = "IT'S A DRAW! Try again...";
        resultText.className = 'draw';

        // Reset after delay for another round
        setTimeout(() => {
            resetRPSScreen();
        }, 2000);
    } else if (result === 'win') {
        resultText.textContent = 'YOU WIN! You attack first!';
        resultText.className = 'win';
        firstAttacker = playerIndex;
    } else {
        resultText.textContent = 'YOU LOSE! Enemy attacks first.';
        resultText.className = 'lose';
        firstAttacker = 1 - playerIndex;
    }
}

function resetRPSScreen() {
    document.getElementById('rps-choices').classList.remove('hidden');
    document.getElementById('rps-status').classList.add('hidden');
    document.getElementById('rps-result').classList.add('hidden');

    document.querySelectorAll('.rps-btn').forEach(btn => {
        btn.disabled = false;
        btn.classList.remove('selected');
    });
}

function toggleRotation() {
    isHorizontal = !isHorizontal;
    document.getElementById('orientation').textContent = isHorizontal ? 'Horizontal' : 'Vertical';
}

// Utility
function getCell(gridId, x, y) {
    return document.querySelector(`#${gridId} .cell[data-x="${x}"][data-y="${y}"]`);
}
