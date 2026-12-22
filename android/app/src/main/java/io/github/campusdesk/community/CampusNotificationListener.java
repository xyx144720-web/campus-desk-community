package io.github.campusdesk.community;

import android.app.Notification;
import android.os.Bundle;
import android.service.notification.NotificationListenerService;
import android.service.notification.StatusBarNotification;
import java.time.Instant;
import java.time.ZoneId;
import java.time.LocalDate;

public final class CampusNotificationListener extends NotificationListenerService {
    static volatile boolean connected=false;
    @Override public void onListenerConnected(){
        // Never enumerate, retrieve, or backfill historical notifications.
        connected=true;
        Store s=new Store(this);
        s.listenerState(true);
        if(s.auto())SyncJob.schedule(this,false);
    }
    @Override public void onListenerDisconnected(){connected=false;new Store(this).listenerState(false);}
    @Override public void onNotificationPosted(StatusBarNotification sbn){
        if(sbn==null)return;
        Store store=new Store(this);
        if(!store.capture()||!MainActivity.hasAccess(this))return;
        store.callback();
        String selected=store.source(), defaultSms=Store.smsPackage(this);
        if(defaultSms==null||!defaultSms.equals(selected)||!selected.equals(sbn.getPackageName()))return;
        store.stage("matched","已收到所选短信应用的新通知");
        try {
            Notification n=sbn.getNotification();
            if(n==null||n.extras==null){store.drop("通知正文未提供");return;}
            if((n.flags&Notification.FLAG_GROUP_SUMMARY)!=0){store.drop("聚合通知已跳过，等待单条新短信");return;}
            if((n.flags&Notification.FLAG_ONGOING_EVENT)!=0||Notification.CATEGORY_ERROR.equals(n.category)||
                    Notification.CATEGORY_PROGRESS.equals(n.category)||Notification.CATEGORY_SERVICE.equals(n.category)){
                store.drop("状态或发送类通知已跳过");return;
            }
            long now=System.currentTimeMillis(), posted=sbn.getPostTime(), when=NoticePayloadPolicy.visibleTime(posted,0,now);
            if(when<0){store.drop("非近期通知已跳过");return;}
            Bundle extras=n.extras;
            CharSequence title=extras.getCharSequence(Notification.EXTRA_TITLE), body;
            // Only the newest incoming MessagingStyle message; never read/store sender identity.
            if(extras.containsKey(Notification.EXTRA_MESSAGES)){
                android.os.Parcelable[] bundleArray=extras.getParcelableArray(Notification.EXTRA_MESSAGES);
                if(bundleArray==null||bundleArray.length==0){store.drop("系统未提供单条消息");return;}
                java.util.List<Notification.MessagingStyle.Message> messages=
                        Notification.MessagingStyle.Message.getMessagesFromBundleArray(bundleArray);
                Notification.MessagingStyle.Message latest=null;
                for(Notification.MessagingStyle.Message m:messages)
                    if(m!=null&&(latest==null||m.getTimestamp()>=latest.getTimestamp()))latest=m;
                if(latest==null){store.drop("未找到单条新消息");return;}
                // Android defines null sender as this device's own message; do not infer incoming direction.
                if(latest.getSenderPerson()==null){store.drop("方向不明确或发出消息，已跳过");return;}
                when=NoticePayloadPolicy.visibleTime(posted,latest.getTimestamp(),now);
                if(when<0){store.drop("消息时间较早，已跳过");return;}
                body=latest.getText();
            } else {
                // Some vendor SMS apps use ordinary/BigText fields. Do not reconstruct aggregated
                // notification content or fall back to alternate fields of withheld MessagingStyle messages.
                body=NoticePayloadPolicy.standardText(extras.getCharSequence(Notification.EXTRA_TEXT),
                        extras.getCharSequence(Notification.EXTRA_BIG_TEXT),
                        extras.getCharSequenceArray(Notification.EXTRA_TEXT_LINES));
            }
            if(NoticePayloadPolicy.summary(body)){store.drop("系统未提供可用的单条短信正文");return;}
            if(NoticePayloadPolicy.outgoing(title,body)){store.drop("发出或发送状态消息，已跳过");return;}
            store.stage("parsed","成功读取单条通知，正在本地分类");
            LocalDate today=Instant.ofEpochMilli(now).atZone(ZoneId.systemDefault()).toLocalDate();
            NoticeClassifier.Result r=NoticeClassifier.classify(title,body,today);
            // No payload body/title retained, logged, or forwarded.
            if(r==null){store.drop("不符合提醒规则或属于隐私过滤项");return;}
            store.stage("classified","规则命中，正在本地去重");
            if(!store.capture()||!MainActivity.hasAccess(this)||!selected.equals(store.source())||
                    !selected.equals(Store.smsPackage(this))){store.drop("授权或短信来源已变化");return;}
            if(store.captureEvent(sbn.getKey(),when,r,Math.min(posted,now))){
                store.stage("queued","已进入本地待同步队列");
                if(store.auto())SyncJob.schedule(this,false);
            }else store.drop("已去重、队列已满或采集已暂停");
        }catch(RuntimeException ignored){store.drop("系统通知格式无法读取，已安全跳过");}
    }
}
