const WebSocket = require('ws');
const http = require('http');
const fs = require('fs');
const path = require('path');

const PORT = process.env.PORT || 3000;

// Create HTTP server to serve static files
const server = http.createServer((req, res) => {
    let filePath = req.url === '/' ? '/index.html' : req.url;
    filePath = path.join(__dirname, 'public', filePath);

    const ext = path.extname(filePath);
    const contentTypes = {
        '.html': 'text/html',
        '.css': 'text/css',
        '.js': 'application/javascript'
    };

    fs.readFile(filePath, (err, content) => {
        if (err) {
            res.writeHead(404);
            res.end('Not Found');
        } else {
            res.writeHead(200, { 'Content-Type': contentTypes[ext] || 'text/plain' });
            res.end(content);
        }
    });
});

// WebSocket server
const wss = new WebSocket.Server({ server });

// Game rooms storage
const rooms = new Map();

// Game state structure
function createGame() {
    return {
        players: [],
        boards: [null, null],
        ships: [null, null],
        ready: [false, false],
        currentTurn: 0,
        phase: 'waiting', // waiting, rps, placement, playing, ended
        hits: [[], []], // Track hits for each player
        rpsChoices: [null, null] // Rock-Paper-Scissors choices
    };
}

wss.on('connection', (ws) => {
    console.log('New connection');

    ws.on('message', (data) => {
        const message = JSON.parse(data);

        switch (message.type) {
            case 'join':
                handleJoin(ws, message.roomCode);
                break;
            case 'rps_choice':
                handleRPS(ws, message.choice);
                break;
            case 'place_ships':
                handlePlaceShips(ws, message.ships);
                break;
            case 'attack':
                handleAttack(ws, message.x, message.y);
                break;
        }
    });

    ws.on('close', () => {
        handleDisconnect(ws);
    });
});

function handleJoin(ws, roomCode) {
    // Validate room code
    if (!/^\d{4}$/.test(roomCode)) {
        ws.send(JSON.stringify({ type: 'error', message: 'Invalid room code. Must be 4 digits.' }));
        return;
    }

    let room = rooms.get(roomCode);

    if (!room) {
        // Create new room
        room = createGame();
        rooms.set(roomCode, room);
    }

    if (room.players.length >= 2) {
        ws.send(JSON.stringify({ type: 'error', message: 'Room is full!' }));
        return;
    }

    // Add player to room
    const playerIndex = room.players.length;
    room.players.push(ws);
    ws.roomCode = roomCode;
    ws.playerIndex = playerIndex;

    ws.send(JSON.stringify({
        type: 'joined',
        playerIndex,
        roomCode
    }));

    console.log(`Player ${playerIndex + 1} joined room ${roomCode}`);

    if (room.players.length === 2) {
        room.phase = 'rps';
        room.players.forEach((player, idx) => {
            player.send(JSON.stringify({
                type: 'rps_start',
                playerIndex: idx
            }));
        });
    } else {
        ws.send(JSON.stringify({ type: 'waiting' }));
    }
}

function handleRPS(ws, choice) {
    const room = rooms.get(ws.roomCode);
    if (!room || room.phase !== 'rps') return;

    const validChoices = ['rock', 'paper', 'scissors'];
    if (!validChoices.includes(choice)) {
        ws.send(JSON.stringify({ type: 'error', message: 'Invalid choice!' }));
        return;
    }

    const playerIndex = ws.playerIndex;
    room.rpsChoices[playerIndex] = choice;

    ws.send(JSON.stringify({ type: 'rps_chosen' }));

    // Check if both players have chosen
    if (room.rpsChoices[0] && room.rpsChoices[1]) {
        const choice0 = room.rpsChoices[0];
        const choice1 = room.rpsChoices[1];

        let winner = null;
        let isDraw = false;

        if (choice0 === choice1) {
            // Draw - reset and try again
            isDraw = true;
            room.rpsChoices = [null, null];
        } else if (
            (choice0 === 'rock' && choice1 === 'scissors') ||
            (choice0 === 'paper' && choice1 === 'rock') ||
            (choice0 === 'scissors' && choice1 === 'paper')
        ) {
            winner = 0;
        } else {
            winner = 1;
        }

        if (isDraw) {
            // Notify both players of draw
            room.players.forEach((player, idx) => {
                player.send(JSON.stringify({
                    type: 'rps_result',
                    yourChoice: room.rpsChoices[idx] || (idx === 0 ? choice0 : choice1),
                    opponentChoice: idx === 0 ? choice1 : choice0,
                    result: 'draw'
                }));
            });
        } else {
            // We have a winner - they attack first
            room.currentTurn = winner;
            room.phase = 'placement';

            room.players.forEach((player, idx) => {
                player.send(JSON.stringify({
                    type: 'rps_result',
                    yourChoice: idx === 0 ? choice0 : choice1,
                    opponentChoice: idx === 0 ? choice1 : choice0,
                    result: idx === winner ? 'win' : 'lose',
                    firstAttacker: winner
                }));
            });

            // Short delay then start placement
            setTimeout(() => {
                room.players.forEach((player, idx) => {
                    player.send(JSON.stringify({
                        type: 'placement_start',
                        playerIndex: idx,
                        firstAttacker: winner
                    }));
                });
            }, 2500);
        }
    } else {
        ws.send(JSON.stringify({ type: 'rps_waiting' }));
    }
}

function handlePlaceShips(ws, ships) {
    const room = rooms.get(ws.roomCode);
    if (!room) return;

    const playerIndex = ws.playerIndex;

    // Validate ships
    if (!validateShips(ships)) {
        ws.send(JSON.stringify({ type: 'error', message: 'Invalid ship placement!' }));
        return;
    }

    room.ships[playerIndex] = ships;
    room.boards[playerIndex] = createBoard(ships);
    room.ready[playerIndex] = true;

    ws.send(JSON.stringify({ type: 'ships_placed' }));

    // Check if both players are ready
    if (room.ready[0] && room.ready[1]) {
        room.phase = 'playing';
        // currentTurn was set by RPS winner

        room.players.forEach((player, idx) => {
            player.send(JSON.stringify({
                type: 'battle_start',
                yourTurn: idx === room.currentTurn,
                firstAttacker: room.currentTurn
            }));
        });
    } else {
        ws.send(JSON.stringify({ type: 'waiting_opponent' }));
    }
}

function validateShips(ships) {
    if (!ships || ships.length !== 3) return false;

    const expectedSizes = [4, 3, 2];
    const board = Array(8).fill(null).map(() => Array(8).fill(false));

    for (let i = 0; i < ships.length; i++) {
        const ship = ships[i];
        if (ship.size !== expectedSizes[i]) return false;

        for (let j = 0; j < ship.size; j++) {
            const x = ship.horizontal ? ship.x + j : ship.x;
            const y = ship.horizontal ? ship.y : ship.y + j;

            if (x < 0 || x >= 8 || y < 0 || y >= 8) return false;
            if (board[y][x]) return false; // Overlap
            board[y][x] = true;
        }
    }

    return true;
}

function createBoard(ships) {
    const board = Array(8).fill(null).map(() => Array(8).fill(0));

    ships.forEach((ship, shipIndex) => {
        for (let i = 0; i < ship.size; i++) {
            const x = ship.horizontal ? ship.x + i : ship.x;
            const y = ship.horizontal ? ship.y : ship.y + i;
            board[y][x] = shipIndex + 1; // Ship ID (1, 2, or 3)
        }
    });

    return board;
}

function handleAttack(ws, x, y) {
    const room = rooms.get(ws.roomCode);
    if (!room || room.phase !== 'playing') return;

    const attackerIndex = ws.playerIndex;
    const defenderIndex = 1 - attackerIndex;

    if (room.currentTurn !== attackerIndex) {
        ws.send(JSON.stringify({ type: 'error', message: 'Not your turn!' }));
        return;
    }

    // Check if already attacked this cell
    const alreadyHit = room.hits[attackerIndex].some(h => h.x === x && h.y === y);
    if (alreadyHit) {
        ws.send(JSON.stringify({ type: 'error', message: 'Already attacked this cell!' }));
        return;
    }

    const defenderBoard = room.boards[defenderIndex];
    const hit = defenderBoard[y][x] > 0;
    const shipId = defenderBoard[y][x];

    room.hits[attackerIndex].push({ x, y, hit, shipId });

    // Check if ship is sunk
    let sunk = false;
    let sunkShip = null;
    if (hit) {
        const ship = room.ships[defenderIndex][shipId - 1];
        const shipCells = [];
        for (let i = 0; i < ship.size; i++) {
            const sx = ship.horizontal ? ship.x + i : ship.x;
            const sy = ship.horizontal ? ship.y : ship.y + i;
            shipCells.push({ x: sx, y: sy });
        }

        sunk = shipCells.every(cell =>
            room.hits[attackerIndex].some(h => h.x === cell.x && h.y === cell.y && h.hit)
        );

        if (sunk) {
            sunkShip = ship;
        }
    }

    // Check for winner
    let winner = null;
    const totalShipCells = 4 + 3 + 2; // 9 cells total
    const hitCount = room.hits[attackerIndex].filter(h => h.hit).length;
    if (hitCount === totalShipCells) {
        winner = attackerIndex;
        room.phase = 'ended';
    }

    // Always switch turns (alternating attacks)
    room.currentTurn = defenderIndex;

    // Send result to both players
    const attackResult = {
        type: 'attack_result',
        x, y, hit, sunk,
        sunkShip: sunk ? sunkShip : null,
        attacker: attackerIndex,
        nextTurn: room.currentTurn,
        winner
    };

    room.players.forEach(player => {
        player.send(JSON.stringify(attackResult));
    });
}

function handleDisconnect(ws) {
    const roomCode = ws.roomCode;
    if (!roomCode) return;

    const room = rooms.get(roomCode);
    if (!room) return;

    console.log(`Player disconnected from room ${roomCode}`);

    // Notify other player
    room.players.forEach(player => {
        if (player !== ws && player.readyState === WebSocket.OPEN) {
            player.send(JSON.stringify({
                type: 'opponent_disconnected'
            }));
        }
    });

    // Clean up room
    rooms.delete(roomCode);
}

server.listen(PORT, () => {
    console.log(`Battleship server running on http://localhost:${PORT}`);
});
