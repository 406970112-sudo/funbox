const { getAccessToken, getStoredUser } = require("./auth");
const { guestKey, accountGuestKey, battleStorage } = require("./battle-api");

const RECENT_ROOM_KEY = "funboxRecentScoreRoomV1";
const SESSION_KEY = "funboxScoreSessionV1";
const HOST_PASSWORD_KEY = "funboxHostScoreRoomPasswordsV1";

// Keep the original top-level shape for existing installs. Older entries are
// flat and bounded. Guest credentials stay in SESSION_KEY, never in the card.
const ROOM_LIMIT = 20;

function readRooms(key) {
  const saved = wx.getStorageSync(key);
  if (!saved?.roomId) return [];
  const { previous, ...latest } = saved;
  return [latest, ...(Array.isArray(previous) ? previous : [])];
}

function writeRooms(key, rooms) {
  const [latest, ...previous] = rooms.slice(0, ROOM_LIMIT);
  if (latest) wx.setStorageSync(key, previous.length ? { ...latest, previous } : latest);
  else wx.removeStorageSync(key);
}

function accountId() {
  return (getAccessToken() && getStoredUser()?.id) || "";
}

function holdemSeats(saved) {
  const seats = Array.isArray(saved?.rooms) ? saved.rooms : [saved];
  return seats.filter(room => room?.roomId && room.code);
}

// Run before login listeners reopen the home card or an invitation. Only the
// first account after guest play may present this key. The server still checks
// ownership in each room, including invites that don't carry a room code.
function claimBattleRooms(userId) {
  const guest = wx.getStorageSync(guestKey);
  if (!guest) return;
  wx.setStorageSync(accountGuestKey(userId), guest);
  wx.removeStorageSync(guestKey);
  const rooms = readRooms(RECENT_ROOM_KEY);
  const passwords = getHostPasswords();
  let moved = false;
  for (const game of require("./battle-links").games) {
    const from = battleStorage("", game), to = battleStorage(userId, game);
    const last = wx.getStorageSync(from);
    if (game === "holdem") {
      const seats = holdemSeats(last);
      if (seats.length) {
        const older = holdemSeats(wx.getStorageSync(to)).filter(t => !seats.some(r => r.roomId === t.roomId));
        wx.setStorageSync(to, { rooms: [...seats, ...older].slice(0, 12) });
      }
    } else if (last?.code) {
      wx.setStorageSync(to, last);
    }
    if (last) {
      wx.removeStorageSync(from);
    }
    for (const key of Object.keys(passwords)) {
      if (!key.startsWith(from + ".")) continue;
      passwords[to + key.slice(from.length)] = passwords[key];
      delete passwords[key];
      moved = true;
    }
  }
  if (moved) wx.setStorageSync(HOST_PASSWORD_KEY, passwords);
  const seen = new Set();
  const recent = rooms.filter(room => {
    if (!room?.roomId) return false;
    if (room.credentialKind !== "battle" || (room.userId && room.userId !== userId)) return true;
    if (seen.has(room.roomId)) return false;
    room.userId = userId;
    seen.add(room.roomId);
    return true;
  });
  if (seen.size) writeRooms(RECENT_ROOM_KEY, recent);
}

function getScoreSession(roomId) {
  const userId = accountId();
  return readRooms(SESSION_KEY).find(session => !session.removed && session.guestToken &&
    (!roomId || session.roomId === roomId) && (!session.userId || session.userId === userId)) || null;
}

// Keep the signed proof in the bounded credential store, never in recent
// cards or page data. A revoked seat cannot be resumed as an active session.
function markScoreRemoved(roomId, credential, code) {
  if (credential?.kind !== "guest") return;
  writeRooms(SESSION_KEY, readRooms(SESSION_KEY).map(item =>
    item.roomId === roomId && item.guestToken === credential.token
      ? { ...item, removed: true, code: code || item.code } : item));
}

function previousScoreToken(roomId, code) {
  const owner = accountId();
  const seat = readRooms(SESSION_KEY).find(item =>
    (roomId ? item.roomId === roomId : code && item.code === code) &&
    (!item.userId || item.userId === owner));
  return seat?.guestToken || "";
}

function saveScoreSession(session) {
  const userId = accountId();
  const previous = readRooms(SESSION_KEY).filter(item =>
    item.roomId !== session.roomId || (item.userId && item.userId !== userId));
  writeRooms(SESSION_KEY, [{
    roomId: session.roomId,
    guestToken: session.guestToken,
    participantId: session.participantId || "",
    userId,
    savedAt: Date.now(),
    sessionId: `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`,
  }, ...previous]);
}

function clearScoreSession(roomId) {
  if (!roomId) return wx.removeStorageSync(SESSION_KEY);
  const session = getScoreSession(roomId);
  if (session) writeRooms(SESSION_KEY, readRooms(SESSION_KEY).filter(item => item.sessionId !== session.sessionId));
}

function clearRecentScoreRoom(roomId, { keepSeat = false } = {}) {
  if (!roomId) return;
  const rooms = readRooms(RECENT_ROOM_KEY);
  const userId = accountId();
  const keep = rooms.filter(item => item.roomId !== roomId || (item.userId && item.userId !== userId));
  if (keep.length !== rooms.length) writeRooms(RECENT_ROOM_KEY, keep);
  if (!keepSeat && /^\d{6}$/.test(roomId)) {
    const key = battleStorage(userId, rooms.find(item => item.roomId === roomId && item.userId === userId)?.gameType);
    const last = wx.getStorageSync(key);
    if (last?.code === roomId && !last.final) wx.setStorageSync(key, {});
    clearHostRoomPassword(key + "." + roomId);
  }
}

function rememberRoom(recent) {
  const previous = readRooms(RECENT_ROOM_KEY).filter(item =>
    item.roomId !== recent.roomId || (item.userId || "") !== (recent.userId || ""));
  writeRooms(RECENT_ROOM_KEY, [recent, ...previous]);
}

function saveRecentScoreRoom(room, credential) {
  if (!room || !room.id || !credential || !credential.token) return;
  let ownership;
  if (credential.kind === "guest") {
    let session = getScoreSession(room.id);
    if (!session || session.guestToken !== credential.token) return;
    // Give legacy sessions a non-secret identity without duplicating the guest token.
    if (!session.sessionId) {
      saveScoreSession(session);
      return saveRecentScoreRoom(room, credential);
    }
    // A seat may have been bound to a login after it was created anonymously.
    const owner = room.participants?.find(p => p.id === room.selfParticipantId)?.userId;
    if ((owner && !session.userId) || (room.code && session.code !== room.code)) {
      session = { ...session, userId: session.userId || owner || "", code: room.code || session.code };
      writeRooms(SESSION_KEY, readRooms(SESSION_KEY).map(item => item.sessionId === session.sessionId ? session : item));
    }
    ownership = { credentialKind: "guest", guestSessionId: session.sessionId };
    if (session.userId) ownership.userId = session.userId;
  } else if (credential.kind === "account") {
    const user = getStoredUser();
    if (!user || !user.id || credential.token !== getAccessToken()) return;
    ownership = { credentialKind: "account", userId: user.id };
  } else return;
  if (room.status === "settled" || room.status === "cancelled") {
    clearRecentScoreRoom(room.id);
    return;
  }
  if (room.status !== "waiting" && room.status !== "active") return;
  rememberRoom({
    roomId: room.id, name: room.name || "", gameType: room.gameType || "generic",
    status: room.status, ...ownership,
  });
}

function hasBattleStatement(room) {
  // Settled points matches and early exit statements have no normal-game final.
  return Boolean(room.final || room.match?.done || (room.me < 0 && room.matchId));
}

function battleFinished(room) {
  return room.left || room.closed || room.phase === "result" || hasBattleStatement(room);
}

function saveRecentBattleRoom(room, gameType = "threeCard") {
  if (!room?.code) return;
  if (battleFinished(room)) return clearRecentScoreRoom(room.code);
  rememberRoom(battleCard(room, accountId(), gameType));
}

function battleCard(room, userId, gameType = "threeCard") {
  const deploying = gameType === "junqi" && room.phase === "deploy";
  return {
    ...(gameType === "holdem" ? { tableId: room.roomId } : {}),
    ...(deploying ? { deploying: true } : {}),
    roomId: room.code, name: room.title || require("./battle-links").gameTitle(gameType), gameType,
    status: deploying || room.hand || room.phase === "playing" || room.joker?.phase === "playing" ? "active" : "waiting",
    credentialKind: "battle", userId,
  };
}

function getRecentScoreRoom() {
  const userId = accountId();
  const canResumeBattle = Boolean(userId || (!getAccessToken() && wx.getStorageSync(guestKey)));
  const found = readRooms(RECENT_ROOM_KEY).find(recent => {
    if (recent.status !== "waiting" && recent.status !== "active") return false;
    if (recent.credentialKind === "battle") {
      return recent.userId === userId && canResumeBattle;
    }
    if (recent.credentialKind === "guest") {
      const session = getScoreSession(recent.roomId);
      return recent.guestSessionId && session?.sessionId === recent.guestSessionId;
    }
    return recent.credentialKind === "account" && userId && recent.userId === userId;
  });
  if (found || !canResumeBattle) return found || null;
  // Pre-upgrade tables only saved the code in the game package. An existing
  // ordered entry takes priority since the old record had no visit time.
  const last = wx.getStorageSync(battleStorage(userId));
  return last && !last.tracked && /^\d{6}$/.test(last.code) ? battleCard(last, userId) : null;
}

function getHostPasswords() {
  const passwords = wx.getStorageSync(HOST_PASSWORD_KEY);
  return passwords && typeof passwords === "object" && !Array.isArray(passwords) ? passwords : {};
}

function saveHostRoomPassword(roomId, password, version = 0) {
  if (!roomId || !password) return;
  const passwords = getHostPasswords();
  passwords[roomId] = { password: String(password), savedAt: Date.now(), version };
  wx.setStorageSync(HOST_PASSWORD_KEY, passwords);
}

function getHostRoomPassword(roomId, version = 0) {
  if (!roomId) return "";
  const entry = getHostPasswords()[roomId];
  return entry?.password && (entry.version || 0) === version ? String(entry.password) : "";
}

function clearHostRoomPassword(roomId) {
  if (!roomId) return;
  const passwords = getHostPasswords();
  if (!passwords[roomId]) return;
  delete passwords[roomId];
  if (Object.keys(passwords).length) {
    wx.setStorageSync(HOST_PASSWORD_KEY, passwords);
  } else {
    wx.removeStorageSync(HOST_PASSWORD_KEY);
  }
}

function credentialForRoom(roomId, accessToken) {
  const stored = getScoreSession(roomId);
  if (stored && stored.roomId === roomId) {
    return { kind: "guest", token: stored.guestToken };
  }
  if (accessToken) {
    return { kind: "account", token: accessToken };
  }
  return null;
}

module.exports = {
  claimBattleRooms,
  battleFinished,
  hasBattleStatement,
  markScoreRemoved,
  previousScoreToken,
  saveRecentBattleRoom,
  saveRecentScoreRoom,
  getRecentScoreRoom,
  clearRecentScoreRoom,
  clearHostRoomPassword,
  clearScoreSession,
  credentialForRoom,
  getHostRoomPassword,
  getScoreSession,
  saveHostRoomPassword,
  saveScoreSession,
};
