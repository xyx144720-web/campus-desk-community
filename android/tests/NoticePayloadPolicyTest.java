package io.github.campusdesk.community;

import java.time.LocalDate;

/** Synthetic inputs only; no real message content, sender, or code fixture. */
public final class NoticePayloadPolicyTest {
    static int count=0;
    static void check(boolean b){count++;if(!b)throw new AssertionError("payload fixture "+count);}
    static final String DELIVERY="合成物流测试：请凭取件码到服务站领取包裹。";
    static final LocalDate TODAY=LocalDate.of(2026,12,22);
    static boolean delivery(CharSequence raw){
        NoticeClassifier.Result r=NoticeClassifier.classify(null,raw,TODAY);
        return r!=null&&"delivery".equals(r.category);
    }
    public static void main(String[] args){
        check(delivery(DELIVERY));
        check(delivery(DELIVERY+" 回复TD退订"));
        check(delivery(NoticePayloadPolicy.standardText("1条新短信",DELIVERY,null)));
        check(delivery(NoticePayloadPolicy.standardText(null,DELIVERY,null)));
        check(delivery(NoticePayloadPolicy.standardText("合成物流测试：请凭取件码…",DELIVERY,null)));
        check(delivery(NoticePayloadPolicy.standardText(DELIVERY,DELIVERY,null)));
        check(delivery(NoticePayloadPolicy.standardText("新信息",null,new CharSequence[]{DELIVERY})));
        check(NoticePayloadPolicy.standardText("2条新消息",DELIVERY,null)==null);
        check(NoticePayloadPolicy.standardText("12条未读短信",DELIVERY,null)==null);
        check(NoticePayloadPolicy.standardText("1条新消息",DELIVERY,new CharSequence[]{"a","b"})==null);
        check(NoticePayloadPolicy.standardText("其他事项",DELIVERY,null)==null);
        check(NoticePayloadPolicy.standardText("1条新消息",DELIVERY+"\n合成另一条",null)==null);
        check(NoticePayloadPolicy.standardText("新消息",null,null)==null);
        check(NoticePayloadPolicy.standardText(null,null,null)==null);
        check(!delivery(NoticePayloadPolicy.standardText("1条新消息","请凭取件码领取包裹，登录验证码（虚构）",null)));
        check(!delivery(DELIVERY+" 限时抢购"));
        check(NoticePayloadPolicy.outgoing("短信发送失败",DELIVERY));
        check(!NoticePayloadPolicy.outgoing(null,DELIVERY));
        long now=1797926400000L, post=now-1000;
        check(NoticePayloadPolicy.visibleTime(post,0,now)==post);
        check(NoticePayloadPolicy.visibleTime(post,now-600000,now)==now-600000);
        check(NoticePayloadPolicy.visibleTime(post,now-960000,now)==-1);
        check(NoticePayloadPolicy.visibleTime(now-180000,0,now)==-1);
        check(NoticePayloadPolicy.visibleTime(now+120000,0,now)==-1);
        check(NoticePayloadPolicy.visibleTime(post,now+120000,now)==-1);
        check(NoticePayloadPolicy.visibleTime(0,now,now)==-1);
        System.out.println("PASS "+count+" synthetic Android payload policy checks");
    }
}
