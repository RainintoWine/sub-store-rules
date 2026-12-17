// 更新：2026-11-27 00:57（UTC+8）；补齐 OpenBot AI 分流，并让全局模式 GLOBAL 可选择全部 provider 节点与策略组。
function main(config) {
  // ============================================================================
  // 1. 核心系统参数注入
  // ============================================================================
  // 端口与 external-controller 交由客户端管理，避免跨平台覆写冲突。
  config["allow-lan"] = true;
  config["bind-address"] = "*";
  config["unified-delay"] = true;
  config["mode"] = "rule";
  config["ipv6"] = false;
  config["tcp-concurrent"] = true;

  config["profile"] = {
    ...config["profile"],
    "store-selected": true,
    "store-fake-ip": true
  };

  // 保留客户端的 TUN 开关、协议栈与严格路由设置；排除 Tailscale 网段避免原生端 TUN 劫持。
  config["tun"] = {
    ...config["tun"],
    "auto-route": true,
    "auto-detect-interface": true,
    "dns-hijack": ["any:53", "tcp://any:53"],
    "route-exclude-address": [
      ...new Set([
        ...(config["tun"]?.["route-exclude-address"] ?? []),
        "100.64.0.0/10",
        "fd7a:115c:a1e0::/48"
      ])
    ]
  };

  config["sniffer"] = {
    "enable": true,
    "parse-pure-ip": true,
    "override-destination": false,
    "sniff": {
      "HTTP": { "ports": [80, "8080-8880"] },
      "TLS": { "ports": [443, 8443] },
      "QUIC": { "ports": [443, 8443] }
    },
    "skip-domain": ["Mijia Cloud", "dlg.io.mi.com", "+.push.apple.com", "+.ts.net"],
    "skip-dst-address": ["100.64.0.0/10", "fd7a:115c:a1e0::/48"]
  };

  config["dns"] = {
    "enable": true,
    "listen": "0.0.0.0:1053",
    "ipv6": false,
    "enhanced-mode": "fake-ip",
    "fake-ip-range": "198.18.0.1/16",
    "respect-rules": true,
    "use-hosts": false,
    "use-system-hosts": false,
    "fake-ip-filter": [
      "geosite:private",
      "geosite:category-ntp",
      "+.stun.*",
      "+.stun.*.*",
      "stun.*.*",
      "+.push.apple.com",
      "+.ts.net"
    ],
    "nameserver": [
      "https://1.1.1.1/dns-query#🚦节点选择",
      "https://8.8.8.8/dns-query#🚦节点选择"
    ],
    "proxy-server-nameserver": [
      "https://223.5.5.5/dns-query#DIRECT",
      "https://1.12.12.12/dns-query#DIRECT"
    ],
    "nameserver-policy": {
      "+.ts.net": "100.100.100.100#Tailscale-Direct",
      "geosite:private": "system",
      "+.bing.com": [
        "https://1.1.1.1/dns-query#🚦节点选择",
        "https://8.8.8.8/dns-query#🚦节点选择"
      ],
      "geosite:cn": [
        "https://223.5.5.5/dns-query#DIRECT",
        "https://1.12.12.12/dns-query#DIRECT"
      ]
    }
  };
  // ============================================================================
  // 1.5 节点名称预处理（保留国旗及高低质量标记，清理其他装饰 emoji）
  // ============================================================================
  // ⬢、⬡ 已由 rename 判定；这里保留，不重新判断倍率或来源档次。
  const decorativeEmoji = /\p{Extended_Pictographic}[\uFE0E\uFE0F]?|[0-9#*]\uFE0F?\u20E3/gu;
  const keepEmoji = /^(?:[0-9]\uFE0F?\u20E3|[Ⓜ\u{1F130}-\u{1F149}\u{1F170}-\u{1F189}][\uFE0E\uFE0F]?)$/u;
  if (config.proxies && Array.isArray(config.proxies)) {
    const nameTracker = new Map();
    const renamedNodes = new Map();

    config.proxies.forEach((p, index) => {
      if (typeof p.name === "string") {
        const originalName = p.name;
        const baseName = p.name
          .replace(decorativeEmoji, emoji => keepEmoji.test(emoji) ? emoji : "")
          .replace(/[\u{1F3FB}-\u{1F3FF}\u200D]/gu, "")
          .replace(/\s{2,}/g, " ")
          .trim() || `节点 ${index + 1}`;

        let suffix = nameTracker.get(baseName) || 1;
        let uniqueName = baseName;
        while (renamedNodes.has(uniqueName)) {
          suffix += 1;
          uniqueName = `${baseName} #${suffix}`;
        }
        nameTracker.set(baseName, suffix);
        renamedNodes.set(uniqueName, uniqueName);
        renamedNodes.set(originalName, uniqueName);
        p.name = uniqueName;
      }
    });

    config.proxies.forEach(p => {
      if (typeof p["dialer-proxy"] === "string" && renamedNodes.has(p["dialer-proxy"])) {
        p["dialer-proxy"] = renamedNodes.get(p["dialer-proxy"]);
      }
    });
  }

  // ============================================================================
  // 2. 高性能正则匹配引擎
  // ============================================================================
  const regexHighQuality = /^⬢/u;
  const regexLowQuality = /^⬡/u;

  const regionData = {
    "香港": { emoji: "🇭🇰", keywords: ["香港", "(?<![a-zA-Z])(?:HK|HKG|Hong[\\s_-]*Kong)(?![a-zA-Z])"] },
    "台湾": { emoji: "🇹🇼", keywords: ["台湾", "臺灣", "台灣", "新北", "彰化", "台北", "臺北", "(?<![a-zA-Z])(?:TW|TWN|Tai[\\s_-]*wan|Taipei|TPE|TSA|KHH)(?![a-zA-Z])"] },
    "新加坡": { emoji: "🇸🇬", keywords: ["新加坡", "星加坡", "狮城", "獅城", "(?<![a-zA-Z])(?:SG|SGP|Singapore|SIN|XSP)(?![a-zA-Z])"] },
    "韩国": { emoji: "🇰🇷", keywords: ["韩国", "韓國", "首尔", "首爾", "春川", "南朝鲜", "(?<![a-zA-Z])(?:KR|KOR|South[\\s_-]*Korea|Seoul|Chuncheon|ICN)(?![a-zA-Z])"] },
    "日本": { emoji: "🇯🇵", keywords: ["日本", "东京", "東京", "大[阪坂]", "埼玉", "(?<![a-zA-Z])(?:JP|JPN|Japan|Tokyo|Osaka|NRT|HND|KIX|CTS|FUK)(?![a-zA-Z])"] },
    "美国": { emoji: "🇺🇸", keywords: ["美国", "美國", "波特兰", "达拉斯", "俄勒冈", "凤凰城", "费利蒙", "硅谷", "拉斯维加斯", "洛杉矶", "圣何塞", "圣克拉拉", "西雅图", "芝加哥", "哥伦布", "纽约", "(?<![a-zA-Z])(?:US|USA|United[\\s_-]*States|Los[\\s_-]*Angeles|San[\\s_-]*Jose|Silicon[\\s_-]*Valley|Michigan|ATL|BUF|DFW|EWR|IAD|JFK|LAX|MCI|MIA|ORD|PDX|PHX|SEA|SFO|SJC)(?![a-zA-Z])"] },
  };

  // 只读取开头主国旗；文字兜底不检查 # 后的机场名。
  const standardFlags = ["🇭🇰","🇲🇴","🇹🇼","🇯🇵","🇰🇵","🇰🇷","🇸🇬","🇺🇸","🇬🇧","🇫🇷","🇩🇪","🇦🇺","🇦🇪","🇦🇫","🇦🇱","🇩🇿","🇦🇴","🇦🇷","🇦🇲","🇦🇹","🇦🇿","🇧🇭","🇧🇩","🇧🇾","🇧🇪","🇧🇿","🇧🇯","🇧🇹","🇧🇴","🇧🇦","🇧🇼","🇧🇷","🇻🇬","🇧🇳","🇧🇬","🇧🇫","🇧🇮","🇰🇭","🇨🇲","🇨🇦","🇨🇻","🇰🇾","🇨🇫","🇹🇩","🇨🇱","🇨🇴","🇰🇲","🇨🇩","🇨🇬","🇨🇷","🇭🇷","🇨🇾","🇨🇿","🇩🇰","🇩🇯","🇩🇴","🇪🇨","🇪🇬","🇸🇻","🇬🇶","🇪🇷","🇪🇪","🇪🇹","🇫🇯","🇫🇮","🇬🇦","🇬🇲","🇬🇪","🇬🇭","🇬🇷","🇬🇱","🇬🇹","🇬🇼","🇬🇳","🇬🇾","🇭🇹","🇭🇳","🇭🇺","🇮🇸","🇮🇩","🇮🇳","🇮🇷","🇮🇶","🇮🇪","🇮🇲","🇮🇱","🇮🇹","🇨🇮","🇯🇲","🇯🇴","🇰🇿","🇰🇪","🇰🇼","🇰🇬","🇱🇦","🇱🇻","🇱🇧","🇱🇸","🇱🇷","🇱🇾","🇱🇹","🇱🇺","🇲🇰","🇲🇬","🇲🇼","🇲🇾","🇲🇻","🇸🇴","🇲🇱","🇲🇹","🇲🇷","🇲🇺","🇲🇽","🇲🇩","🇲🇨","🇲🇳","🇲🇪","🇲🇦","🇲🇿","🇲🇲","🇳🇦","🇳🇵","🇳🇱","🇳🇿","🇳🇮","🇳🇪","🇳🇬","🇳🇴","🇴🇲","🇵🇰","🇵🇦","🇵🇾","🇵🇪","🇵🇭","🇵🇹","🇵🇷","🇶🇦","🇷🇴","🇷🇺","🇷🇼","🇸🇲","🇸🇦","🇸🇳","🇷🇸","🇸🇱","🇸🇰","🇸🇮","🇿🇦","🇪🇸","🇱🇰","🇸🇩","🇸🇷","🇸🇿","🇸🇪","🇨🇭","🇸🇾","🇹🇯","🇹🇿","🇹🇭","🇹🇬","🇹🇴","🇹🇹","🇹🇳","🇹🇷","🇹🇲","🇻🇮","🇺🇬","🇺🇦","🇺🇾","🇺🇿","🇻🇪","🇻🇳","🇾🇪","🇿🇲","🇿🇼","🇦🇩","🇷🇪","🇵🇱","🇬🇺","🇻🇦","🇱🇮","🇨🇼","🇸🇨","🇦🇶","🇬🇮","🇨🇺","🇫🇴","🇦🇽","🇧🇲","🇹🇱"];
  const standardFlagPattern = "(?:" + standardFlags.join("|") + ")";
  const regionPrefix = "(?:[⬢⬡]\\s*)?";
  const regexRegions = {};
  for (const [region, data] of Object.entries(regionData)) {
    regexRegions[region] = new RegExp(`^(?:${regionPrefix}${data.emoji}|(?!${regionPrefix}${standardFlagPattern})(?=[^#]*(?:${data.keywords.join('|')})))`, 'iu');
  }

  // ============================================================================
  // 3. 策略组装 (竖排易编辑排版)
  // ============================================================================
  const probe = {
    url: "https://cp.cloudflare.com/generate_204",
    timeout: 2000,
    "expected-status": 204
  };
  const baseUT = {
    ...probe,
    type: "url-test", 
    interval: 60,
    tolerance: 50,
    "max-failed-times": 2,
    lazy: true, 
    "empty-fallback": "REJECT",
    hidden: true 
  };
  
  // 高低质量只影响可选节点池，不改变 baseUT 的测速参数。
  const high = {
    auto: "⬢♻️自动选择",
    jp: "⬢🇯🇵日本节点",
    us: "⬢🇺🇸美国节点",
    hk: "⬢🇭🇰香港节点",
    tw: "⬢🇹🇼台湾节点",
    sg: "⬢🇸🇬新加坡节点",
    kr: "⬢🇰🇷韩国节点",
    cold: "⬢🧊冷门节点"
  };
  const low = {
    auto: "⬡♻️自动选择",
    jp: "⬡🇯🇵日本节点",
    us: "⬡🇺🇸美国节点",
    hk: "⬡🇭🇰香港节点",
    tw: "⬡🇹🇼台湾节点",
    sg: "⬡🇸🇬新加坡节点",
    kr: "⬡🇰🇷韩国节点",
    cold: "⬡🧊冷门节点"
  };
  const highRegionalPools = [high.jp, high.us, high.hk, high.tw, high.sg, high.kr, high.cold];
  const lowRegionalPools = [low.jp, low.us, low.hk, low.tw, low.sg, low.kr, low.cold];
  const highAllPools = [high.auto, ...highRegionalPools];
  const lowAllPools = [low.auto, ...lowRegionalPools];
  const allQualityPools = [...highAllPools, ...lowAllPools];
  const nodes = config.proxies || [];
  const membersByGroup = new Map();
  for (const node of nodes) {
    const quality = regexHighQuality.test(node.name) ? high : regexLowQuality.test(node.name) ? low : null;
    const region = quality && Object.keys(regexRegions).find(region => regexRegions[region].test(node.name));
    const name = quality ? region ? node.name[0] + regionData[region].emoji + region + "节点" : quality.cold : "未标记节点";
    if (!membersByGroup.has(name)) membersByGroup.set(name, []);
    membersByGroup.get(name).push(node);
  }
  config["proxy-providers"] = { ...config["proxy-providers"] };
  const poolNames = new Map();
  for (const [group, payload] of membersByGroup) {
    const name = "节点池/" + group;
    if (name in config["proxy-providers"]) throw new Error("节点池名称冲突：" + name);
    config["proxy-providers"][name] = {
      type: "inline", payload,
      "health-check": {
        ...probe, enable: group !== "未标记节点",
        interval: baseUT.interval, lazy: baseUT.lazy
      }
    };
    poolNames.set(group, name);
  }
  // 被 dialer-proxy 引用的节点仍保留全局名称，避免迁移节点池后链式连接失效。
  const dialerTargets = new Set(nodes.map(node => node["dialer-proxy"]));
  config.proxies = [
    ...nodes.filter(node => dialerTargets.has(node.name) && node.name !== "Tailscale-Direct"),
    // 原生 Tailscale 端直连出口，绕开 auto-detect-interface 对物理网卡的绑定。
    { name: "Tailscale-Direct", type: "direct", "interface-name": "Tailscale", udp: true }
  ];
  const poolRefs = groups => {
    const use = groups.map(group => poolNames.get(group)).filter(Boolean);
    return use.length ? { use } : { proxies: ["REJECT"] };
  };
  const select = (name, proxies, extra = {}) => {
    const group = { ...probe, name, type: "select", ...(proxies ? { proxies } : {}), ...extra };
    if (group["include-all"]) {
      delete group["include-all"];
      group.use = Object.keys(config["proxy-providers"]);
      if (!group.use.length && !group.proxies) group.proxies = ["REJECT"];
    }
    return group;
  };
  const autoPool = (name, groups = [name]) => ({ ...baseUT, name, ...poolRefs(groups) });

  const groups = [
    // 业务面板顺序与单分组保持一致。
    select("🚦节点选择", [...highAllPools, "👆手动选择", ...lowAllPools], { "include-all": true }),
    select("👆手动选择", [...highRegionalPools, ...lowRegionalPools], { "include-all": true }),
    select("🤖人工智能", [
      high.us, high.jp, low.us, low.jp, "🚦节点选择", "👆手动选择",
      high.auto, high.tw, high.sg, high.kr, high.cold,
      low.auto, low.tw, low.sg, low.kr, low.cold
    ], {
      "include-all": true,
      "exclude-filter": "(?i)" + regexRegions["香港"].source
    }),
    select("🪙Crypto", [
      high.sg, high.us, high.hk, high.tw, "🚦节点选择", "👆手动选择",
      high.kr, high.jp, high.cold, high.auto,
      low.kr, low.jp, low.cold, low.auto,
      low.us, low.hk, low.tw, low.sg, "🎯全球直连"
    ], { "include-all": true }),
    select("📺油管视频", [
      low.auto, high.auto, ...lowRegionalPools,
      "🚦节点选择", "👆手动选择", ...highRegionalPools
    ]),
    select("📲社交平台", [
      high.auto, low.auto, "🚦节点选择", "👆手动选择",
      ...highRegionalPools, ...lowRegionalPools
    ]),
    select("🍿国际媒体", [
      low.auto, high.auto, "🚦节点选择", "👆手动选择",
      ...lowRegionalPools, ...highRegionalPools
    ]),
    select("🇬谷歌服务", ["🤖人工智能", "🚦节点选择", "👆手动选择", ...highAllPools, ...lowAllPools, "🎯全球直连"]),
    select("Ⓜ️微软服务", ["🤖人工智能", "🚦节点选择", "👆手动选择", "🎯全球直连", ...highAllPools, ...lowAllPools]),
    select("🍎苹果服务", ["🤖人工智能", "🎯全球直连", "🚦节点选择", "👆手动选择", ...highAllPools, ...lowAllPools]),
    select("🎮游戏平台", ["🎯全球直连", "🚦节点选择", "👆手动选择", ...highAllPools, ...lowAllPools]),
    select("🚇Tailscale", [
      "DIRECT", low.auto, low.hk, "🚦节点选择", "👆手动选择", "🎯全球直连",
      ...lowAllPools.filter(name => name !== low.hk && name !== low.auto), ...highAllPools
    ], { "include-all": true }),
    // 没有成员时返回 REJECT，避免空分组显示为可测速的 COMPATIBLE。
    select(high.cold, null, {
      "empty-fallback": "REJECT",
      ...poolRefs([high.cold])
    }),
    select(low.cold, null, {
      "empty-fallback": "REJECT",
      ...poolRefs([low.cold])
    }),

    select("🎯全球直连", ["DIRECT", "👆手动选择", ...highAllPools, ...lowAllPools]),
    select("🐟漏网之鱼", ["🚦节点选择", "👆手动选择", "🎯全球直连", ...allQualityPools]),
    select("🍃净化拦截", ["REJECT", "DIRECT"]),

    // 所有 url-test 均继承单分组的 baseUT。
    // 各组引用同一批节点池，共享测速记录，独立选优。
    autoPool(high.auto, highRegionalPools),
    autoPool(high.hk), autoPool(high.tw), autoPool(high.jp),
    autoPool(high.us), autoPool(high.sg), autoPool(high.kr),
    autoPool(low.auto, lowRegionalPools),
    autoPool(low.hk), autoPool(low.tw), autoPool(low.jp),
    autoPool(low.us), autoPool(low.sg), autoPool(low.kr)
  ];
  // 内置 GLOBAL 不会展开 proxy-providers；自定义时同时保留全部策略组和全部节点。
  config["proxy-groups"] = [
    select("GLOBAL", groups.map(group => group.name), { "include-all": true }),
    ...groups
  ];
  // ============================================================================
  config["geodata-mode"] = false;
  config["geo-auto-update"] = true;
  config["geo-update-interval"] = 24;
  config["geox-url"] = {
    "mmdb": "https://cdn.jsdelivr.net/gh/appshubcc/bett-rules@release/geoip.metadb",
    "geosite": "https://cdn.jsdelivr.net/gh/appshubcc/bett-rules@release/geosite.dat",
    "asn": "https://cdn.jsdelivr.net/gh/appshubcc/bett-rules@release/GeoLite2-ASN.mmdb"
  };

  config["rule-providers"] = {
    "AI": {
      "type": "http",
      "behavior": "classical",
      "format": "yaml",
      "interval": 86400,
      "url": "https://cdn.jsdelivr.net/gh/VPSDance/ai-proxy-rules@main/rules/clash/global.yaml",
      "path": "./ruleset/AI.yaml"
    },
    "AdBlock": {
      "type": "http",
      "behavior": "domain",
      "format": "mrs",
      "interval": 28800,
      "url": "https://cdn.jsdelivr.net/gh/217heidai/adblockfilters@main/rules/adblockmihomo.mrs",
      "path": "./ruleset/AdBlock.mrs"
    },
    "Emby": {
      "type": "http",
      "behavior": "domain",
      "format": "mrs",
      "interval": 86400,
      "url": "https://cdn.jsdelivr.net/gh/666OS/rules@release/mihomo/domain/Emby.mrs",
      "path": "./ruleset/Emby.mrs"
    },
    "EmbyIP": {
      "type": "http",
      "behavior": "ipcidr",
      "format": "mrs",
      "interval": 86400,
      "url": "https://cdn.jsdelivr.net/gh/666OS/rules@release/mihomo/ip/Emby.mrs",
      "path": "./ruleset/EmbyIP.mrs"
    }
  };

  // 官方 Tailscale DERP 中继节点 IP（来源: tailscale debug derp-map，27 区域 93 节点），仅匹配 TCP 443，不拦截 UDP 直连
  const tailscaleDerpIPv4 = [
    "199.38.181.104","199.38.181.71","209.177.145.120","199.38.181.103","209.177.145.118","199.38.181.93",
    "192.73.240.161","192.73.240.132","192.73.240.121","172.237.61.194","172.237.61.190","172.237.61.197",
    "209.177.158.246","199.38.182.118","209.177.158.15","192.73.242.187","192.73.242.204","192.73.242.28",
    "176.58.93.248","176.58.93.27","176.58.93.154","176.58.93.147","102.67.165.90","102.67.165.36",
    "102.67.165.185","192.73.243.135","192.73.243.141","192.73.243.229","192.73.244.245","208.111.40.216",
    "208.111.40.12","176.58.90.147","176.58.90.104","176.58.90.207","45.159.97.144","45.159.97.233",
    "45.159.97.61","192.73.252.65","208.111.34.178","192.73.252.134","103.6.84.152","205.147.105.78",
    "205.147.105.30","162.248.221.199","162.248.221.248","162.248.221.215","45.159.98.196","45.159.98.145",
    "45.159.98.253","185.34.3.232","185.34.3.75","185.34.3.207","102.67.167.245","102.67.167.188",
    "102.67.167.37","167.235.72.200","49.13.204.141","49.12.193.137","5.161.218.233","178.156.134.232",
    "178.156.152.106","178.156.152.91","65.109.143.62","46.62.141.44","157.180.28.32","95.217.2.165",
    "172.237.72.43","172.237.66.30","172.237.72.79","172.237.72.8","185.40.234.113","185.40.234.219",
    "185.40.234.53","185.178.202.101","185.40.234.176","185.178.202.33","185.40.234.77","172.105.179.230",
    "172.105.169.57","172.105.166.103","172.236.162.33","172.236.162.42","172.236.162.40","172.237.28.183",
    "172.238.6.179","172.238.6.34","172.238.6.180","176.58.92.144","176.58.92.254","176.58.88.183",
    "209.177.156.94","209.177.156.197","192.73.248.83"
  ];
  const tailscaleDerpIPv6 = [
    "2607:f740:f::bc","2607:f740:f::5c9","2607:f740:f::3eb","2607:f740:f::e19","2607:f740:f::ed2","2607:f740:f::afd",
    "2607:f740:14::61c","2607:f740:14::500","2607:f740:14::40c","2600:3c0d::2000:d2ff:fe43:1790","2600:3c0d::2000:62ff:febe:2e67","2600:3c0d::2000:3bff:fe44:6166",
    "2607:f740:e::811","2607:f740:e::4c8","2607:f740:e::b17","2607:f740:16::640","2607:f740:16::c23","2607:f740:16::5c",
    "2a00:dd80:3c::807","2a00:dd80:3c::343","2a00:dd80:3c::3d5","2a00:dd80:3c::b09","2c0f:edb0:0:10::963","2c0f:edb0:0:10::599",
    "2c0f:edb0:0:10::b59","2607:f740:17::476","2607:f740:17::475","2607:f740:17::4e4","2607:f740:c::646","2607:f740:c::e1b",
    "2607:f740:c::10","2a00:dd80:3e::363","2a00:dd80:3e::f2e","2a00:dd80:3e::c19","2a00:dd80:14:10::335","2a00:dd80:14:10::34a",
    "2a00:dd80:14:10::20","2607:f740:0:3f::287","2607:f740:0:3f::f4","2607:f740:0:3f::44c","2403:2500:8000:1::ef6","2403:2500:8000:1::e9a",
    "2403:2500:8000:1::5fb","2607:f740:50::1d1","2607:f740:50::ca4","2607:f740:50::f10","2a00:dd80:40:100::316","2a00:dd80:40:100::211",
    "2a00:dd80:40:100::3f","2a00:dd80:3f:100::76f","2a00:dd80:3f:100::97e","2a00:dd80:3f:100::a50","2c0f:edb0:2000:1::2e9","2c0f:edb0:2000:1::188",
    "2c0f:edb0:2000:1::2c7","2a01:4f8:1c1c:47b6::1","2a01:4f8:1c0c:7d06::1","2a01:4f8:1c1c:5c70::1","2a01:4ff:f0:3db9::1","2a01:4ff:f0:28d4::1",
    "2a01:4ff:f0:3c8e::1","2a01:4ff:f0:3913::1","2a01:4f9:c012:d55c::1","2a01:4f9:c014:f18e::1","2a01:4f9:c012:2e5b::1","2a01:4f9:c012:cd74::1",
    "2600:3c15::2000:6cff:fee4:d799","2600:3c15::2000:3dff:fe44:50aa","2600:3c15::2000:adff:fe08:6fab","2600:3c15::2000:53ff:fe48:a668","2a00:dd80:20::8f","2a00:dd80:20::a25",
    "2a00:dd80:20::8a6","2a00:dd80:20::af9","2a00:dd80:20::e67","2a00:dd80:20::ae2","2a00:dd80:20::bcf","2400:8907::2000:ceff:fe8d:4f4e",
    "2400:8907::2000:2fff:fea7:57f4","2400:8907::2000:ccff:fe1f:80da","2600:3c16::2000:4aff:febf:b61","2600:3c16::2000:80ff:fef0:6f28","2600:3c16::2000:74ff:fe05:5fa3","2600:3c18::2000:b1ff:fea9:4560",
    "2600:3c18::2000:3fff:fe80:3ebd","2600:3c18::2000:acff:fe8e:3ed5","2600:3c18::2000:60ff:fe0f:6e83","2a00:dd80:3a::b33","2a00:dd80:3a::ed","2a00:dd80:3a::dfa",
    "2607:f740:100::c05","2607:f740:100::cad","2607:f740:100::359"
  ];
  const tailscaleDerpRules = [
    ...tailscaleDerpIPv4.map(ip => `AND,((IP-CIDR,${ip}/32,no-resolve),(DST-PORT,443),(NETWORK,TCP)),🚇Tailscale`),
    ...tailscaleDerpIPv6.map(ip => `AND,((IP-CIDR6,${ip}/128,no-resolve),(DST-PORT,443),(NETWORK,TCP)),🚇Tailscale`)
  ];

  // ============================================================================
  // 5. 分流规则
  // ============================================================================
  config["rules"] = [

    // 净化拦截
    "RULE-SET,AdBlock,🍃净化拦截",
    "DOMAIN-SUFFIX,gjfzpt.cn,🍃净化拦截",
    "DOMAIN-SUFFIX,chanct.cn,🍃净化拦截",
    "DOMAIN-SUFFIX,fzapp.ifcert.cn,🍃净化拦截",
    // 上传拦截候选，暂不启用。
    // "DOMAIN,a0.app.xiaomi.com,🍃净化拦截",

    // 按需拒绝非中国目的 IP 的 UDP 443，暂不启用。
    // "AND,((NETWORK,UDP),(DST-PORT,443),(NOT,((GEOIP,CN)))),REJECT",

    // Tailscale 尾网域名与 CGNAT/ULA 网段直连（必须在 private 规则之前，否则会被 GEOSITE/GEOIP,private 拦截）
    "DOMAIN-SUFFIX,ts.net,Tailscale-Direct",
    "IP-CIDR,100.64.0.0/10,Tailscale-Direct,no-resolve",
    "IP-CIDR6,fd7a:115c:a1e0::/48,Tailscale-Direct,no-resolve",
    // Tailscale 客户端进程仅限制 UDP 直连（保证 STUN 打洞与 P2P 直连不走代理，TCP 控制面与中继交由 🚇Tailscale 处理）
    "AND,((PROCESS-NAME,tailscaled.exe),(NETWORK,UDP)),DIRECT",
    "AND,((PROCESS-NAME,tailscale-ipn.exe),(NETWORK,UDP)),DIRECT",
    "AND,((PROCESS-NAME,tailscale.exe),(NETWORK,UDP)),DIRECT",
    // 私有网络固定直连
    "GEOSITE,private,DIRECT",
    "GEOIP,private,DIRECT,no-resolve",
    // Tailscale 控制面与 DERP 中继独立分流（含官方中继节点 IP 的 TCP 443，默认 DIRECT，按需可切节点）
    "DOMAIN-SUFFIX,tailscale.com,🚇Tailscale",
    "DOMAIN-SUFFIX,tailscale.io,🚇Tailscale",
    ...tailscaleDerpRules,
    
    // IP 检测网站统一走 AI 组
    "DOMAIN-SUFFIX,ipforai.cc,🤖人工智能",
    "DOMAIN-SUFFIX,ipjudge.org,🤖人工智能",
    "DOMAIN-SUFFIX,ipure.dev,🤖人工智能",
    "DOMAIN-SUFFIX,ping0.cc,🤖人工智能",
    "DOMAIN-SUFFIX,ippure.com,🤖人工智能",
    "DOMAIN-SUFFIX,cleanip.io,🤖人工智能",
    
    // 人工智能优先
    "DOMAIN-SUFFIX,openevidence.com,🤖人工智能",
    "DOMAIN-SUFFIX,openbot.run,🤖人工智能",
    "RULE-SET,AI,🤖人工智能,no-resolve",
    "GEOSITE,apple-intelligence,🤖人工智能",

    // 加密货币、支付与行情
    "GEOSITE,category-cryptocurrency,🪙Crypto",
    "GEOSITE,paypal,🪙Crypto",
    "GEOSITE,wise,🪙Crypto",
    "DOMAIN-SUFFIX,tradingview.com,🪙Crypto",

    // YouTube
    "GEOSITE,youtube,📺油管视频",

    // 社交与通信
    "GEOSITE,category-social-media-!cn,📲社交平台",
    "GEOSITE,category-communication,📲社交平台",
    "GEOSITE,reddit,📲社交平台",
    "GEOSITE,tiktok,📲社交平台",
    "GEOSITE,pinterest,📲社交平台",
    "GEOSITE,tumblr,📲社交平台",
    "GEOSITE,snap,📲社交平台",
    "GEOSITE,quora,📲社交平台",
    "GEOSITE,medium,📲社交平台",
    "GEOSITE,kakao,📲社交平台",
    "GEOSITE,naver,📲社交平台",

    // Bing 优先于微软国内例外
    "GEOSITE,bing,Ⓜ️微软服务",

    // 更新及国内游戏下载优先直连
    "GEOSITE,win-update,🎯全球直连",
    "GEOSITE,category-games-cn,🎯全球直连",
    "GEOSITE,category-games@cn,🎯全球直连",
    "GEOSITE,category-game-platforms-download@cn,🎯全球直连",

    // 其余游戏先于泛娱乐
    "GEOSITE,category-games-!cn,🎮游戏平台",
    "GEOSITE,category-game-platforms-download,🎮游戏平台",

    // 厂商国内适用入口
    "GEOSITE,microsoft@cn,🎯全球直连",
    "GEOSITE,apple@cn,🎯全球直连",

    // 国内娱乐与新闻媒体
    "GEOSITE,category-entertainment-cn,🎯全球直连",
    "GEOSITE,category-media-cn,🎯全球直连",
    "GEOSITE,category-entertainment@cn,🎯全球直连",
    "GEOSITE,category-media@cn,🎯全球直连",

    // 国际媒体及小类补充
    "GEOSITE,category-entertainment,🍿国际媒体",
    "GEOSITE,category-media,🍿国际媒体",
    "GEOSITE,biliintl,🍿国际媒体",
    "GEOSITE,iqiyi@!cn,🍿国际媒体",
    "GEOSITE,streamable,🍿国际媒体",
    "GEOSITE,skyperfect,🍿国际媒体",
    "RULE-SET,Emby,🍿国际媒体",

    // 三大厂商剩余业务
    "GEOSITE,google,🇬谷歌服务",
    "GEOSITE,microsoft,Ⓜ️微软服务",
    "GEOSITE,apple,🍎苹果服务",

    // 通用域名边界
    "GEOSITE,geolocation-!cn,🚦节点选择",
    "GEOSITE,cn,🎯全球直连",

    // 业务 IP 补充，不主动解析
    "GEOIP,telegram,📲社交平台,no-resolve",
    "GEOIP,facebook,📲社交平台,no-resolve",
    "GEOIP,twitter,📲社交平台,no-resolve",
    "GEOIP,tiktok,📲社交平台,no-resolve",
    "GEOIP,netflix,🍿国际媒体,no-resolve",
    "GEOIP,spotify,🍿国际媒体,no-resolve",
    "GEOIP,bilibili,🍿国际媒体,no-resolve",
    "RULE-SET,EmbyIP,🍿国际媒体,no-resolve",
    "GEOIP,steam,🎮游戏平台,no-resolve",
    "GEOIP,google,🇬谷歌服务,no-resolve",
    "GEOIP,microsoft,Ⓜ️微软服务,no-resolve",
    "GEOIP,apple,🍎苹果服务,no-resolve",

    // 中国 IP 与最终兜底
    "GEOIP,CN,🎯全球直连,no-resolve",
    "MATCH,🐟漏网之鱼"
  ];

  return config;
}
