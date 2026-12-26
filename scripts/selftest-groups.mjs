// selftest-groups.mjs — 分组注册表（从 selftest.mjs 拆出，入口只留调度）
// 组号是并行分片与 KOM_SELFTEST_GROUPS 的唯一定位符：按 n 排序后注册。
// 组数不硬编码——入口只校验组号从 1 连续到 N（缺号、重号都会让分片错位，必须报错）。
// 新增分组文件：这里加一行 import + 展开；守卫组 50 钉住入口体积，注册表不该挤回入口。
import { groups as groupsA } from './selftests/groups-a.mjs';
import { groups as groupsB } from './selftests/groups-b.mjs';
import { groups as groupsC } from './selftests/groups-c.mjs';
import { groups as groupsC1 } from './selftests/groups-c1.mjs';
import { groups as groupsD } from './selftests/groups-d.mjs';
import { groups as groupsE } from './selftests/groups-e.mjs';
import { groups as groupsF } from './selftests/groups-f.mjs';
import { groups as groupsG } from './selftests/groups-g.mjs';
import { groups as groupsH } from './selftests/groups-h.mjs';
import { groups as groupsI } from './selftests/groups-i.mjs';
import { groups as groupsJ } from './selftests/groups-j.mjs';
import { groups as groupsK } from './selftests/groups-k.mjs';
import { groups as groupsL } from './selftests/groups-l.mjs';
import { groups as groupsM } from './selftests/groups-m.mjs';
import { groups as groupsN } from './selftests/groups-n.mjs';
import { groups as groupsO } from './selftests/groups-o.mjs';
import { groups as groupsP } from './selftests/groups-p.mjs';
import { groups as groupsQ } from './selftests/groups-q.mjs';
import { groups as groupsR } from './selftests/groups-r.mjs';
import { groups as groupsS } from './selftests/groups-s.mjs';
import { groups as groupsT } from './selftests/groups-t.mjs';
import { groups as groupsU } from './selftests/groups-u.mjs';
import { groups as groupsV } from './selftests/groups-v.mjs';
import { groups as groupsW } from './selftests/groups-w.mjs';
import { groups as groupsX } from './selftests/groups-x.mjs';
import { groups as groupsY } from './selftests/groups-y.mjs';
import { groups as groupsZ } from './selftests/groups-z.mjs';
import { groups as groupsAA } from './selftests/groups-aa.mjs';
import { groups as groupsAB } from './selftests/groups-ab.mjs';
import { groups as groupsAC } from './selftests/groups-ac.mjs';
import { groups as groupsAD } from './selftests/groups-ad.mjs';
import { groups as groupsAE } from './selftests/groups-ae.mjs';
import { groups as groupsAF } from './selftests/groups-af.mjs';
import { groups as groupsAG } from './selftests/groups-ag.mjs';
import { groups as groupsAH } from './selftests/groups-ah.mjs';
import { groups as groupsAI } from './selftests/groups-ai.mjs';
import { groups as groupsAJ } from './selftests/groups-aj.mjs';
import { groups as groupsAK } from './selftests/groups-ak.mjs';
import { groups as groupsAL } from './selftests/groups-al.mjs';
import { groups as groupsAM } from './selftests/groups-am.mjs';
import { groups as groupsAN } from './selftests/groups-an.mjs';
import { groups as groupsAO } from './selftests/groups-ao.mjs';
import { groups as groupsAP } from './selftests/groups-ap.mjs';
import { groups as groupsAQ } from './selftests/groups-aq.mjs';
import { groups as groupsAR } from './selftests/groups-ar.mjs';
import { groups as groupsAS } from './selftests/groups-as.mjs';
import { groups as groupsAT } from './selftests/groups-at.mjs';
import { groups as groupsAU } from './selftests/groups-au.mjs';
import { groups as groupsAV } from './selftests/groups-av.mjs';
import { groups as groupsAW } from './selftests/groups-aw.mjs';
import { groups as groupsAX } from './selftests/groups-ax.mjs';
import { groups as groupsAY } from './selftests/groups-ay.mjs';
import { groups as groupsAZ } from './selftests/groups-az.mjs';
import { groups as groupsBA } from './selftests/groups-ba.mjs';
import { groups as groupsBB } from './selftests/groups-bb.mjs';
import { groups as groupsBC } from './selftests/groups-bc.mjs';
import { groups as groupsBD } from './selftests/groups-bd.mjs';
import { groups as groupsBE } from './selftests/groups-be.mjs';
import { groups as groupsBF } from './selftests/groups-bf.mjs';
import { groups as groupsBG } from './selftests/groups-bg.mjs';
import { groups as groupsBH } from './selftests/groups-bh.mjs';
import { groups as groupsBI } from './selftests/groups-bi.mjs';
import { groups as groupsBJ } from './selftests/groups-bj.mjs';
import { groups as groupsBK } from './selftests/groups-bk.mjs';
import { groups as groupsBL } from './selftests/groups-bl.mjs';
import { groups as groupsBM } from './selftests/groups-bm.mjs';
import { groups as groupsBN } from './selftests/groups-bn.mjs';
import { groups as groupsBO } from './selftests/groups-bo.mjs';
import { groups as groupsBP } from './selftests/groups-bp.mjs';
import { groups as groupsBQ } from './selftests/groups-bq.mjs';
import { groups as groupsBR } from './selftests/groups-br.mjs';
import { groups as groupsBS } from './selftests/groups-bs.mjs';
import { groups as groupsBT } from './selftests/groups-bt.mjs';
import { groups as groupsBU } from './selftests/groups-bu.mjs';
import { groups as groupsBV } from './selftests/groups-bv.mjs';
import { groups as groupsBW } from './selftests/groups-bw.mjs';
import { groups as groupsBX } from './selftests/groups-bx.mjs';
import { groups as groupsBY } from './selftests/groups-by.mjs';
import { groups as groupsBZ } from './selftests/groups-bz.mjs';
import { groups as groupsCA } from './selftests/groups-ca.mjs';
import { groups as groupsCB } from './selftests/groups-cb.mjs';
import { groups as groupsCC } from './selftests/groups-cc.mjs';
import { groups as groupsCD } from './selftests/groups-cd.mjs';
import { groups as groupsCE } from './selftests/groups-ce.mjs';
import { groups as groupsCF } from './selftests/groups-cf.mjs';
import { groups as groupsCG } from './selftests/groups-cg.mjs';
import { groups as groupsCH } from './selftests/groups-ch.mjs';
import { groups as groupsCI } from './selftests/groups-ci.mjs';
import { groups as groupsCJ } from './selftests/groups-cj.mjs';
import { groups as groupsCK } from './selftests/groups-ck.mjs';
import { groups as groupsCL } from './selftests/groups-cl.mjs';
import { groups as groupsCM } from './selftests/groups-cm.mjs';
import { groups as groupsCN } from './selftests/groups-cn.mjs';
import { groups as groupsCO } from './selftests/groups-co.mjs';
import { groups as groupsCP } from './selftests/groups-cp.mjs';

export const GROUPS = [
  ...groupsA, ...groupsB, ...groupsC, ...groupsC1, ...groupsD, ...groupsE, ...groupsF,
  ...groupsG, ...groupsH, ...groupsI, ...groupsJ, ...groupsK, ...groupsL,
  ...groupsM, ...groupsN, ...groupsO, ...groupsP, ...groupsQ, ...groupsR,
  ...groupsS, ...groupsT, ...groupsU, ...groupsV, ...groupsW, ...groupsX, ...groupsY, ...groupsZ, ...groupsAA, ...groupsAB, ...groupsAC, ...groupsAD, ...groupsAE, ...groupsAF, ...groupsAG, ...groupsAH, ...groupsAI, ...groupsAJ, ...groupsAK, ...groupsAL, ...groupsAM, ...groupsAN, ...groupsAO, ...groupsAP, ...groupsAQ, ...groupsAR, ...groupsAS, ...groupsAT, ...groupsAU, ...groupsAV, ...groupsAW, ...groupsAX, ...groupsAY, ...groupsAZ, ...groupsBA, ...groupsBB, ...groupsBC, ...groupsBD, ...groupsBE, ...groupsBF, ...groupsBG, ...groupsBH, ...groupsBI, ...groupsBJ, ...groupsBK, ...groupsBL, ...groupsBM, ...groupsBN, ...groupsBO, ...groupsBP, ...groupsBQ, ...groupsBR, ...groupsBS, ...groupsBT, ...groupsBU, ...groupsBV, ...groupsBW, ...groupsBX, ...groupsBY, ...groupsBZ, ...groupsCA, ...groupsCB, ...groupsCC, ...groupsCD, ...groupsCE, ...groupsCF, ...groupsCG, ...groupsCH, ...groupsCI, ...groupsCJ, ...groupsCK, ...groupsCL, ...groupsCM, ...groupsCN, ...groupsCO, ...groupsCP,
].sort((a, b) => a.n - b.n);