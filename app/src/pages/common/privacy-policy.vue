<template>
  <view class="page">
    <cu-custom bgColor="bg-white" isBack><template #content>隐私政策</template></cu-custom>
    <view class="doc">
      <view class="h">一、我们收集的信息</view>
      <view class="p">微信登录标识用于识别账号；您填写的昵称、头像、工种和年龄用于个人资料及平台用户管理。手机号经您主动授权后获取，用于账号联系和用户管理。微信号由您选填，用于平台管理与联系。发布招工时填写的联系人、联系电话用于工友与您联系。</view>

      <view class="h">二、信息如何使用</view>
      <view class="p">联系方式在招工详情页默认脱敏展示，需消耗积分解锁后可见。黑名单记录仅展示经平台人工核实的举报，不展示举报人信息。</view>

      <view class="h">三、信息存储与保护</view>
      <view class="p">招工和简历联系电话加密存储，默认脱敏展示，经允许的联系操作可使用积分解锁。个人资料中的微信号仅供本人和授权管理员查看；平台不会向第三方出售您的个人信息。</view>

      <view class="h">四、您的权利</view>
      <view class="p">您可以在「设置」中清除本地缓存、管理手机号展示，并可直接注销账号；注销后无法登录，历史记录保留用于审计。</view>

      <view class="h">五、联系我们</view>
      <view class="p">如对本政策有疑问，请在「意见反馈」中提交，我们会在 3 个工作日内回复。</view>
    </view>
  </view>
</template>

<script>
export default {}
</script>

<style lang="scss" scoped>
.page { min-height: 100vh; background: #fff; }
.doc { padding: 32rpx; }
.h { font-size: var(--font-control); font-weight: 600; margin: 28rpx 0 12rpx; }
.p { font-size: var(--font-small); color: #555; line-height: 1.8; }
</style>
