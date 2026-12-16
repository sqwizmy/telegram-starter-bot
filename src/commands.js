
import { InlineKeyboard } from "grammy"
import fs from "node:fs"
import path from "node:path"

// ==============================
// CONFIGURATION
// ==============================

const DB_PATH = path.join(process.cwd(), "users.json")

const REFERRAL_TARGET = 5
const PROMO_CODE = "SPASIBOZA5LUDEY"

// ==============================
// DATABASE
// ==============================

function loadUsers() {
  try {
    return JSON.parse(fs.readFileSync(DB_PATH, "utf8"))
  } catch {
    return {}
  }
}

function saveUsers(users) {
  fs.writeFileSync(DB_PATH, JSON.stringify(users, null, 2))
}

// ==============================
// USER REGISTRATION
// ==============================

function registerUser(ctx, referralId = null) {
  const users = loadUsers()
  const telegramId = String(ctx.from.id)

  if (users[telegramId]) {
    return {
      user: users[telegramId],
      isNew: false,
      referrer: null,
      users
    }
  }

  const nextId = Object.values(users).reduce(
    (max, user) =>
      Math.max(max, user.registrationId ?? -1),
    -1
  ) + 1

  let referrer = null

  if (
    referralId &&
    referralId !== telegramId &&
    users[referralId] &&
    !ctx.from.is_bot
  ) {
    referrer = referralId
  }

  users[telegramId] = {
    registrationId: nextId,
    registrationDate: new Date().toISOString(),
    firstName: ctx.from.first_name || "Пользователь",
    referredBy: referrer,
    rewardClaimed: false
  }

  saveUsers(users)

  return {
    user: users[telegramId],
    isNew: true,
    referrer,
    users
  }
}

// ==============================
// REFERRAL REWARD
// ==============================

async function checkReferralReward(bot, users, referrerId) {
  if (!referrerId || !users[referrerId]) return

  const referrer = users[referrerId]

  if (referrer.rewardClaimed) return

  const invited = Object.values(users).filter(
    user => user.referredBy === referrerId
  ).length

  if (invited >= REFERRAL_TARGET) {
    try {
      await bot.api.sendMessage(
        Number(referrerId),
        `🎉 ПОЗДРАВЛЯЕМ!

Ты пригласил 5 человек в FocusOnMeapps!

🏆 ТВОЯ НАГРАДА:

🎁 Твой промокод:
${PROMO_CODE}

💎 Используй его в игре «Из Грязи в Князи»!

Спасибо, что развиваешь FocusOnMeapps вместе с нами! 🚀`
      )

      referrer.rewardClaimed = true
      saveUsers(users)

    } catch (error) {
      console.error("Не удалось отправить промокод:", error)
    }
  }
}

// ==============================
// COMMANDS
// ==============================

export function registerCommands(bot) {

  // START
  bot.command("start", async (ctx) => {
    const payload = String(ctx.match || "").trim()

    const referralId = payload.startsWith("ref_")
      ? payload.slice(4)
      : null

    const result = registerUser(ctx, referralId)

    if (result.isNew && result.referrer) {
      await checkReferralReward(
        bot,
        result.users,
        result.referrer
      )
    }

    return ctx.reply(
      `Привет! 👋

Добро пожаловать в FocusOnMeapps!

Нажимай на кнопку «Открыть», которая находится в боте, и начинай становиться лучше уже сегодня! 🚀`
    )
  })

  // PROFILE
  bot.command("profile", (ctx) => {
    const result = registerUser(ctx)
    const user = result.user
    const from = ctx.from

    const date = new Date(
      user.registrationDate
    ).toLocaleDateString("ru-RU")

    return ctx.reply(
      `👤 ТВОЙ ПРОФИЛЬ

📝 Имя: ${from.first_name || "Не указано"}
📝 Фамилия: ${from.last_name || "Не указана"}
🔗 Никнейм: ${from.username ? "@" + from.username : "Не указан"}

🆔 Telegram ID: ${from.id}
🔢 ID в FocusOnMe: #${user.registrationId}

📅 Дата регистрации: ${date}
🌐 Язык: ${from.language_code || "Не указан"}

⚙️ Статус: Активен 🟢

━━━━━━━━━━━━━━
🚀 FocusOnMeapps`
    )
  })

  // REFERRAL LINK
  bot.command("ref", async (ctx) => {
    const result = registerUser(ctx)
    const userId = String(ctx.from.id)

    const me = await bot.api.getMe()

    const link =
      `https://t.me/${me.username}?start=ref_${userId}`

    const users = loadUsers()

    const invited = Object.values(users).filter(
      user => user.referredBy === userId
    ).length

    return ctx.reply(
      `🎁 РЕФЕРАЛЬНАЯ ПРОГРАММА

Приглашай друзей в FocusOnMeapps!

👥 Твоя цель — 5 приглашённых пользователей.

🏆 НАГРАДА:
Пригласи 5 человек по своей реферальной ссылке и получи промокод на денежный бонус в игре «Из Грязи в Князи»!

📊 Приглашено: ${invited}/5

🔗 ТВОЯ ССЫЛКА:
${link}

🚀 Приглашай друзей и забирай награду!`
    )
  })

  // REFERRAL STATISTICS
  bot.command("refstats", async (ctx) => {
    const result = registerUser(ctx)
    const userId = String(ctx.from.id)
    const users = loadUsers()

    await checkReferralReward(bot, users, userId)

    const updatedUsers = loadUsers()

    const invited = Object.values(updatedUsers).filter(
      user => user.referredBy === userId
    ).length

    const remaining = Math.max(
      0,
      REFERRAL_TARGET - invited
    )

    const rewardClaimed =
      updatedUsers[userId].rewardClaimed

    return ctx.reply(
      `📊 ТВОЯ РЕФЕРАЛЬНАЯ СТАТИСТИКА

👥 Приглашено: ${invited}/5
🎯 Осталось пригласить: ${remaining}

${rewardClaimed
  ? "🏆 Промокод уже выдан!"
  : invited >= 5
    ? "🎁 Награда готова к выдаче!"
    : "🔥 Продолжай приглашать друзей!"}

━━━━━━━━━━━━━━
🚀 FocusOnMeapps`
    )
  })

  // TOP 10
  bot.command("top", (ctx) => {
    const users = loadUsers()

    const leaderboard = Object.entries(users).map(
      ([telegramId, user]) => ({
        name: user.firstName || "Пользователь",
        id: user.registrationId,
        referrals: Object.values(users).filter(
          u => u.referredBy === telegramId
        ).length
      })
    )

    leaderboard.sort(
      (a, b) =>
        b.referrals - a.referrals ||
        a.id - b.id
    )

    const top = leaderboard
      .filter(user => user.referrals > 0)
      .slice(0, 10)

    if (top.length === 0) {
      return ctx.reply(
        "🏆 ТОП ПРИГЛАШЕНИЙ\n\nПока никто не пригласил друзей. Стань первым!"
      )
    }

    const list = top.map(
      (user, index) =>
        `${index + 1}. ${user.name} (#${user.id}) — ${user.referrals} приглашений`
    )

    return ctx.reply(
      `🏆 ТОП-10 ПОЛЬЗОВАТЕЛЕЙ

${list.join("\n")}

━━━━━━━━━━━━━━
🚀 FocusOnMeapps`
    )
  })

  // TOTAL USERS
  bot.command("stats", (ctx) => {
    const users = loadUsers()
    const total = Object.keys(users).length

    return ctx.reply(
      `📊 СТАТИСТИКА FOCUSONME

👥 Всего зарегистрировано пользователей: ${total}

━━━━━━━━━━━━━━
🚀 FocusOnMeapps`
    )
  })

}
