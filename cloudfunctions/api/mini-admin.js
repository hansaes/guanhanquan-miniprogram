const isMiniAdmin = user => !!user && user.status !== 1 && user.isMiniAdmin === true

function operation(user, type, extra = {}) {
  return { type, operatorId: user._id, operatorName: user.nickname || '小程序管理员', at: Date.now(), ...extra }
}

module.exports = { isMiniAdmin, operation }
