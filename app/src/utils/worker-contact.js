import api from '@/api/index.js'

export async function contactWorker(worker, unlock = () => api.unlockWorkerContact(worker.id)) {
  if (!worker.contactAvailable) {
    uni.showToast({ title: '该用户暂未开放联系方式', icon: 'none' })
    return null
  }
  if (worker.contactUnlocked) {
    uni.makePhoneCall({ phoneNumber: worker.contactPhone })
    return null
  }
  const confirmed = await new Promise(resolve => uni.showModal({
    title: '解锁联系方式', content: `将消耗 ${worker.unlockCost} 积分查看联系方式，确认继续？`,
    success: result => resolve(result.confirm), fail: () => resolve(false)
  }))
  if (!confirmed) return null
  const result = await unlock()
  uni.showToast({ title: '已解锁', icon: 'success' })
  return result.data
}
