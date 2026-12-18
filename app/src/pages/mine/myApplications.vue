<template>
  <view class="my-applications">
    <!-- 自定义导航栏 -->
    <cu-custom bgColor="bg-white" isBack>
      <template #content>我的申请</template>
    </cu-custom>
    
    <!-- 状态筛选 -->
    <view class="filter-bar">
      <view 
        v-for="(item, index) in statusFilters" 
        :key="index"
        :class="['filter-item', { active: currentStatus === item.value }]"
        @tap="changeStatus(item.value)"
      >
        {{ item.label }}
      </view>
    </view>
    
    <!-- 申请列表 -->
    <view class="application-list" v-if="applications.length > 0">
      <view 
        class="application-item"
        v-for="(item, index) in applications"
        :key="index"
      >
        <view class="job-info" @tap="viewJobDetail(item.jobId)">
          <view class="job-title">{{ item.jobTitle }}</view>
          <view v-if="item.jobDeleted" class="job-meta">岗位已删除</view>
          <view v-else class="job-meta">
            <text v-if="item.jobContentFormat !== 'post'" class="salary">{{ salaryText({ salary: item.jobSalary, salaryUnit: item.jobSalaryUnit }) }}</text>
            <text class="location">{{ item.jobWorkArea }}</text>
          </view>
          <view class="job-requirements" v-if="item.jobDuration">
            <text class="label">工期：</text>
            <text class="content">{{ item.jobDuration }}</text>
          </view>
        </view>
        
        <view class="employer-info">
          <view class="company-info">
            <text class="company">{{ item.employerName || '雇主' }}</text>
          </view>
          <view class="contact-info" v-if="item.status === 'accepted' && item.employerPhone">
            <text class="phone">{{ item.employerPhone }}</text>
          </view>
          <button v-else-if="item.status === 'accepted' && !item.jobDeleted" class="cancel-btn" @tap="viewJobDetail(item.jobId)">查看联系方式</button>
        </view>
        
        <view class="application-info">
          <view class="cover-letter" v-if="item.coverLetter">
            <text class="label">申请说明：</text>
            <text class="content">{{ item.coverLetter }}</text>
          </view>
          <view class="application-status">
            <text :class="['status-tag', {'status-pending': item.status === 'pending', 'status-accepted': item.status === 'accepted', 'status-rejected': item.status === 'rejected', 'status-cancelled': item.status === 'cancelled'}]">{{ getStatusText(item.status) }}</text>
            <text class="apply-time">{{ formatTime(item.createdAt) }}</text>
          </view>
        </view>
        
        <!-- 取消申请按钮 -->
        <view class="action-bar" v-if="item.status === 'pending'">
          <button role="button" class="cancel-btn" @tap="cancelApplication(item)">取消申请</button>
        </view>
      </view>
    </view>
    
    <!-- 空状态 -->
    <view class="empty-state" v-else>
      <image src="/static/img/icons/empty.png" mode="aspectFit"></image>
      <text>暂无申请记录</text>
    </view>
    
    <!-- 加载更多 -->
    <view class="load-more" v-if="hasMore">
      <text v-if="isLoading">加载中...</text>
      <text v-else @tap="loadMore">加载更多</text>
    </view>
  </view>
</template>

<script>
import API from '@/api/index.js'
import { salaryText } from '@/utils/job'

export default {
  data() {
    return {
      applications: [],
      currentPage: 1,
      pageSize: 20,
      hasMore: true,
      isLoading: false,
      currentStatus: '',
      statusFilters: [
        { label: '全部', value: '' },
        { label: '待处理', value: 'pending' },
        { label: '已接受', value: 'accepted' },
        { label: '已拒绝', value: 'rejected' },
        { label: '已取消', value: 'cancelled' }
      ]
    }
  },
  onLoad() {
    this.loadApplications()
  },
  onPullDownRefresh() {
    this.currentPage = 1
    this.loadApplications().then(() => {
      uni.stopPullDownRefresh()
    })
  },
  methods: {
    salaryText,
    // 加载申请列表
    async loadApplications(isLoadMore = false) {
      if (this.isLoading) return
      
      this.isLoading = true
      try {
        const res = await API.getWorkerApplications({
          page: this.currentPage,
          pageSize: this.pageSize,
          status: this.currentStatus
        })
        
        if (res.code === 0) {
          const { records, totalPage } = res.data
          
          if (isLoadMore) {
            this.applications = [...this.applications, ...records]
          } else {
            this.applications = records
          }
          
          this.hasMore = this.currentPage < totalPage
        } else {
          uni.showToast({
            title: res.message || '获取申请列表失败',
            icon: 'none'
          })
        }
      } catch (err) {
        console.error('获取申请列表失败', err)
        uni.showToast({
          title: '获取申请列表失败',
          icon: 'none'
        })
      } finally {
        this.isLoading = false
      }
    },
    
    // 取消申请
    async cancelApplication(item) {
      try {
        uni.showModal({
          title: '提示',
          content: '确定要取消该申请吗？',
          success: async (res) => {
            if (res.confirm) {
              const result = await API.cancelJobApplication(item.jobId, item.id)
              if (result.code === 0) {
                uni.showToast({
                  title: '取消成功',
                  icon: 'success'
                })
                // 刷新列表
                this.currentPage = 1
                this.loadApplications()
              } else {
                uni.showToast({
                  title: result.message || '取消失败',
                  icon: 'none'
                })
              }
            }
          }
        })
      } catch (err) {
        console.error('取消申请失败', err)
        uni.showToast({
          title: '取消申请失败',
          icon: 'none'
        })
      }
    },
    
    // 加载更多
    loadMore() {
      if (this.hasMore && !this.isLoading) {
        this.currentPage++
        this.loadApplications(true)
      }
    },
    
    // 切换状态
    changeStatus(status) {
      if (this.currentStatus === status) return
      this.currentStatus = status
      this.currentPage = 1
      this.loadApplications()
    },
    
    // 查看工作详情
    viewJobDetail(jobId) {
      if (!jobId) return uni.showToast({ title: '岗位已删除', icon: 'none' })
      uni.navigateTo({
        url: `/pages/jobDetail/jobDetail?id=${jobId}`
      })
    },
    
    // 格式化时间
    formatTime(timeStr) {
      if (!timeStr) return ''
      const date = new Date(timeStr)
      return `${date.getFullYear()}年${date.getMonth() + 1}月${date.getDate()}日 ${date.getHours()}:${date.getMinutes()}`
    },
    
    // 获取状态文本
    getStatusText(status) {
      const statusMap = {
        'pending': '待处理',
        'accepted': '已接受',
        'rejected': '已拒绝',
        'cancelled': '已取消'
      }
      return statusMap[status] || status
    }
  }
}
</script>

<style lang="scss">
.my-applications {
  min-height: 100vh;
  background-color: var(--canvas);
  padding-bottom: 30rpx;
}

.filter-bar {
  display: flex;
  background-color: #FFFFFF;
  padding: 20rpx 30rpx;
  margin-bottom: 20rpx;
  
  .filter-item {
    padding: 10rpx 30rpx;
    font-size: var(--font-body);
    color: var(--muted);
    border-radius: 30rpx;
    margin-right: 20rpx;
    
    &.active {
      background-color: var(--primary);
      color: #FFFFFF;
    }
  }
}

.application-list {
  padding: 0 30rpx;
  
  .application-item {
    background-color: #FFFFFF;
    border-radius: 12rpx;
    padding: 30rpx;
    margin-bottom: 20rpx;
    
    .job-info {
      margin-bottom: 20rpx;
      
      .job-title {
        font-size: 16px;
        font-weight: bold;
        color: var(--text);
        margin-bottom: 10rpx;
      }
      
      .job-meta {
        display: flex;
        align-items: center;
        margin-bottom: 10rpx;
        
        .salary {
          font-size: var(--font-body);
          color: #FF5722;
          margin-right: 20rpx;
        }
        
        .location {
          font-size: var(--font-small);
          color: var(--muted);
        }
      }
      
      .job-requirements {
        font-size: var(--font-small);
        color: var(--muted);
        
        .label {
          color: var(--muted);
          margin-right: 10rpx;
        }
      }
    }
    
    .employer-info {
      display: flex;
      justify-content: space-between;
      align-items: center;
      margin-bottom: 20rpx;
      padding: 15rpx 0;
      border-top: 1rpx solid var(--canvas);
      border-bottom: 1rpx solid var(--canvas);
      
      .company-info {
        .company {
          font-size: var(--font-body);
          color: var(--muted);
          margin-right: 20rpx;
        }
        
        .employer {
          font-size: var(--font-small);
          color: var(--muted);
        }
      }
      
      .contact-info {
        .phone {
          font-size: var(--font-small);
          color: var(--primary);
        }
      }
    }
    
    .application-info {
      .cover-letter {
        font-size: var(--font-small);
        color: var(--muted);
        margin-bottom: 15rpx;
        
        .label {
          color: var(--muted);
          margin-right: 10rpx;
        }
      }
      
      .application-status {
        display: flex;
        justify-content: space-between;
        align-items: center;
        
        .status-tag {
          padding: 4rpx 12rpx;
          border-radius: 20rpx;
          font-size: var(--font-caption);
          
          &.status-pending {
            background-color: #FFC107;
            color: #FFFFFF;
          }
          
          &.status-accepted {
            background-color: var(--primary);
            color: #FFFFFF;
          }
          
          &.status-rejected {
            background-color: #F44336;
            color: #FFFFFF;
          }
          
          &.status-cancelled {
            background-color: #9E9E9E;
            color: #FFFFFF;
          }
        }
        
        .apply-time {
          font-size: var(--font-caption);
          color: var(--muted);
        }
      }
    }
    
    .action-bar {
      margin-top: 20rpx;
      padding-top: 20rpx;
      border-top: 1rpx solid var(--canvas);
      display: flex;
      justify-content: flex-end;
      
      .cancel-btn {
        background-color: var(--canvas);
        color: var(--muted);
        font-size: var(--font-small);
        padding: 10rpx 30rpx;
        border-radius: 30rpx;
        border: none;
        
        &:active {
          background-color: #EEEEEE;
        }
      }
    }
  }
}

.empty-state {
  display: flex;
  flex-direction: column;
  align-items: center;
  padding: 100rpx 0;
  
  image {
    width: 200rpx;
    height: 200rpx;
    margin-bottom: 20rpx;
  }
  
  text {
    font-size: var(--font-body);
    color: var(--muted);
  }
}

.load-more {
  text-align: center;
  padding: 30rpx;
  color: var(--muted);
  font-size: var(--font-body);
}
</style>
