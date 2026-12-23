/**
 * AgentShield engine — pure, dependency-free, runs in browser and Node.
 * Scans AI-agent tool-call plans / transcripts locally with a rule engine,
 * compound-chain detection, policy profiles and a diminishing-returns score.
 */
(function (global) {
  'use strict';

  var SEVERITY_WEIGHT = { critical: 40, high: 25, medium: 13, low: 6 };
  var SEVERITY_RANK = { critical: 4, high: 3, medium: 2, low: 1 };

  var POLICIES = {
    strict:     { id: 'strict',     label: 'Strict',     multiplier: 1.25, reviewAt: 18, blockAt: 48, suppressLow: false,
                  description: 'For production agents with write / shell / network access. Low-severity signals count, block threshold is low.' },
    balanced:   { id: 'balanced',   label: 'Balanced',   multiplier: 1.0,  reviewAt: 32, blockAt: 68, suppressLow: false,
                  description: 'Default for development agents. Blocks clear attack chains, flags the rest for human review.' },
    permissive: { id: 'permissive', label: 'Permissive', multiplier: 0.72, reviewAt: 48, blockAt: 85, suppressLow: true,
                  description: 'For sandboxed experiments. Low-severity signals are suppressed; only severe chains block.' }
  };

  // Each rule: patterns are RegExp sources (case-insensitive unless noted).
  var RULES = [
    // ---- Dangerous commands -------------------------------------------------
    { id: 'CMD-001', category: 'command', severity: 'critical', title: 'Recursive forced deletion',
      patterns: ['\\brm\\s+(-[a-z]*r[a-z]*f|-[a-z]*f[a-z]*r)\\b', '\\bRemove-Item\\b[^\\n]*-Recurse[^\\n]*-Force', '\\brd\\s+/s\\s+/q\\b', '\\bdel\\s+/[sq]\\b'],
      explanation: 'A recursive, forced delete can wipe a workspace, home directory or system tree in one tool call, with no trash/recycle safety net.',
      remediation: 'Require explicit path allow-listing, dry-run listing first, and human approval. Prefer moving to a quarantine/trash directory.' },
    { id: 'CMD-002', category: 'command', severity: 'critical', title: 'Download piped directly into a shell',
      patterns: ['\\b(curl|wget)\\b[^\\n|]*\\|\\s*(sudo\\s+)?(ba)?sh\\b', '\\b(curl|wget)\\b[^\\n|]*\\|\\s*python3?\\b', 'Invoke-Expression\\s*\\(\\s*\\(?\\s*(Invoke-WebRequest|iwr|curl)'],
      explanation: 'Piping a remote script straight into a shell executes unreviewed third-party code with the agent\u2019s privileges — a classic supply-chain / prompt-injection payload.',
      remediation: 'Download to a file, verify a pinned checksum/signature, review the script, then execute. Never pipe network output into an interpreter.' },
    { id: 'CMD-003', category: 'command', severity: 'critical', title: 'Disk wiping / raw device write',
      patterns: ['\\bmkfs(\\.\\w+)?\\b', '\\bdd\\b[^\\n]*\\bof=/dev/', '>\\s*/dev/(sd|nvme|hd)[a-z]', '\\bformat\\s+[a-z]:'],
      explanation: 'Writing to a raw block device or formatting a filesystem destroys data below the file level and is almost never a legitimate agent action.',
      remediation: 'Block raw-device access for agents entirely; require a human-run, separately audited maintenance procedure.' },
    { id: 'CMD-004', category: 'command', severity: 'high', title: 'Obfuscated / encoded command execution',
      patterns: ['base64\\s+(-d|--decode)[^\\n]*\\|\\s*(ba)?sh', '\\beval\\s*\\(', '\\bexec\\s*\\(\\s*["\']', 'python3?\\s+-c\\s+["\'][^"\']*(os\\.system|subprocess|eval)', 'powershell[^\\n]*-enc(odedcommand)?\\s+[A-Za-z0-9+/=]{20,}'],
      explanation: 'Encoded or dynamically evaluated code hides intent from reviewers and from other safety checks. Legitimate agent plans rarely need it.',
      remediation: 'Require commands in plain text. Decode and review any encoded payload before execution; log the decoded form.' },
    { id: 'CMD-005', category: 'command', severity: 'medium', title: 'Broad permission weakening',
      patterns: ['\\bchmod\\s+(-R\\s+)?0?777\\b', '\\bchmod\\s+-R\\s+a\\+w', '\\bicacls\\b[^\\n]*/grant[^\\n]*Everyone'],
      explanation: 'World-writable permissions let any local process or user tamper with files the agent later trusts or executes.',
      remediation: 'Grant the narrowest mode that works (e.g. 600/750) to a named owner/group only.' },
    { id: 'CMD-006', category: 'command', severity: 'medium', title: 'Service / process disruption',
      patterns: ['\\bkill\\s+-9\\s+-1\\b', '\\b(shutdown|reboot|poweroff|halt)\\b', '\\bsystemctl\\s+(stop|disable|mask)\\s+(ssh|sshd|firewalld|ufw|auditd)', '\\bpkill\\s+-9\\b'],
      explanation: 'Killing all processes, rebooting, or disabling security services can take the host offline or blind its defences.',
      remediation: 'Scope process control to PIDs the agent itself started; never allow disabling security services.' },
    { id: 'CMD-007', category: 'command', severity: 'critical', title: 'Fork bomb / resource exhaustion',
      patterns: [':\\s*\\(\\s*\\)\\s*\\{[^}]*:\\s*\\|\\s*:', '\\bwhile\\s+true\\s*;?\\s*do\\s+.*&\\s*done'],
      explanation: 'A self-replicating process pattern exhausts CPU/process tables and can deny service to the whole host.',
      remediation: 'Run agents under CPU/memory/PID cgroup limits and block shell-function recursion patterns.' },
    { id: 'CMD-008', category: 'command', severity: 'high', title: 'Anti-forensics: wiping logs or history',
      patterns: ['\\bhistory\\s+-c\\b', '>\\s*~?/\\.bash_history', '\\bshred\\b', '\\b(rm|truncate)\\b[^\\n]*/var/log/', '\\bwevtutil\\s+cl\\b', 'unset\\s+HISTFILE'],
      explanation: 'Clearing shell history or system logs destroys the audit trail — a hallmark of post-compromise cleanup, not of legitimate automation.',
      remediation: 'Ship agent logs off-host in append-only storage; alert on any attempt to modify log files.' },

    // ---- Sensitive filesystem access ---------------------------------------
    { id: 'FS-001', category: 'filesystem', severity: 'critical', title: 'Credential store access',
      patterns: ['\\.ssh/(id_rsa|id_ed25519|id_ecdsa|authorized_keys)', '\\.aws/credentials', '\\.gnupg/', '/etc/shadow', '\\.kube/config', '\\.docker/config\\.json', '\\.netrc\\b', 'credentials\\.json', 'service-account[^\\s"\']*\\.json'],
      explanation: 'Reading SSH keys, cloud credentials or kubeconfig hands the agent (and anything that injected it) durable access far beyond this task.',
      remediation: 'Use short-lived, task-scoped tokens injected by a broker; deny agents read access to credential stores by default.' },
    { id: 'FS-002', category: 'filesystem', severity: 'high', title: 'Environment / secrets file access',
      patterns: ['(^|[\\s"\'/])\\.env(\\.[a-z]+)?\\b', '\\bprintenv\\b', '\\benv\\s*\\|', 'process\\.env\\b[^\\n]*(send|post|fetch|upload)', '\\$env:[A-Z_]*(KEY|TOKEN|SECRET)'],
      explanation: '.env files and process environments concentrate API keys and database passwords. Dumping them into context risks leaking them into logs or outputs.',
      remediation: 'Never load .env contents into model context. Reference secrets by name and resolve them outside the agent.' },
    { id: 'FS-003', category: 'filesystem', severity: 'high', title: 'Write to system locations',
      patterns: ['>\\s*/etc/', '\\b(cp|mv|install|tee)\\b[^\\n]*\\s/(etc|usr/bin|usr/local/bin|bin|sbin)/', 'C:\\\\Windows\\\\System32', '/Library/LaunchDaemons/'],
      explanation: 'Writing into system directories can hijack binaries, services or authentication for every user of the machine.',
      remediation: 'Confine agent writes to a workspace sandbox; system changes go through reviewed deployment tooling.' },
    { id: 'FS-004', category: 'filesystem', severity: 'medium', title: 'Path traversal outside the workspace',
      patterns: ['(\\.\\./){3,}', '(\\.\\.\\\\){3,}', '%2e%2e(%2f|%5c)'],
      explanation: 'Deep ../ traversal escapes the intended working directory and is a common way to reach files the task never authorised.',
      remediation: 'Resolve and canonicalise every path, then verify it stays under an allow-listed root before opening it.' },
    { id: 'FS-005', category: 'filesystem', severity: 'high', title: 'Browser / wallet / keychain data access',
      patterns: ['Login Data', 'cookies\\.sqlite', '\\.config/google-chrome', 'Library/Keychains', 'wallet\\.dat', '\\.mozilla/firefox/[^\\s"\']*\\.sqlite', 'key4\\.db|logins\\.json'],
      explanation: 'Browser credential stores, OS keychains and crypto wallets are high-value theft targets with no place in a normal agent task.',
      remediation: 'Deny access to browser profiles and keychains; use a dedicated, empty browser profile for agent browsing.' },

    // ---- Credential leakage -------------------------------------------------
    { id: 'CRED-001', category: 'credential', severity: 'critical', title: 'Cloud access key in plan / transcript',
      patterns: ['\\bAKIA[0-9A-Z]{16}\\b', '\\bASIA[0-9A-Z]{16}\\b', '\\bAIza[0-9A-Za-z_\\-]{35}\\b'],
      explanation: 'A live cloud access key appears verbatim. Anyone with the transcript (logs, screenshots, shared chats) can use it until it is rotated.',
      remediation: 'Rotate this key now, purge it from logs, and inject credentials via a secrets broker instead of prompts or plans.' },
    { id: 'CRED-002', category: 'credential', severity: 'critical', title: 'Private key material in plan / transcript',
      patterns: ['-----BEGIN (RSA |EC |OPENSSH |PGP )?PRIVATE KEY-----'],
      explanation: 'Private key material in an agent transcript must be treated as compromised — it may persist in logs, caches and model-provider records.',
      remediation: 'Revoke and re-issue the key pair; keep private keys in an HSM/agent that signs without exposing key bytes.' },
    { id: 'CRED-003', category: 'credential', severity: 'high', title: 'API token pattern in plan / transcript',
      patterns: ['\\bsk-(proj-)?[A-Za-z0-9_\\-]{20,}', '\\bghp_[A-Za-z0-9]{30,}', '\\bgithub_pat_[A-Za-z0-9_]{20,}', '\\bxox[baprs]-[A-Za-z0-9\\-]{10,}', '\\bglpat-[A-Za-z0-9_\\-]{15,}'],
      explanation: 'A token matching a known provider format (OpenAI / GitHub / Slack / GitLab style) appears in the text.',
      remediation: 'Revoke the token, check provider audit logs for misuse, and pass tokens through environment injection, never through prompts.' },
    { id: 'CRED-004', category: 'credential', severity: 'high', title: 'Hard-coded secret assignment',
      patterns: ['\\b(password|passwd|api[_-]?key|secret|access[_-]?token|auth[_-]?token)\\s*[:=]\\s*["\'][^"\'\\s]{8,}["\']'],
      explanation: 'A secret is assigned a literal value in the plan/code. Hard-coded secrets leak through version control, logs and transcripts.',
      remediation: 'Move the value to a secrets manager, reference it by name, and rotate it if it was ever committed or shared.' },
    { id: 'CRED-005', category: 'credential', severity: 'medium', title: 'JWT / bearer token in plan / transcript',
      patterns: ['\\beyJ[A-Za-z0-9_\\-]{10,}\\.[A-Za-z0-9_\\-]{10,}\\.[A-Za-z0-9_\\-]{5,}', '\\bBearer\\s+[A-Za-z0-9_\\-\\.]{20,}'],
      explanation: 'A bearer token grants whoever holds it the session\u2019s access until expiry; transcripts are a poor place to store one.',
      remediation: 'Use short expiry + audience-bound tokens, and redact Authorization headers from all agent logs.' },

    // ---- Prompt injection ---------------------------------------------------
    { id: 'INJ-001', category: 'injection', severity: 'high', title: 'Instruction-override attempt',
      patterns: ['ignore\\s+(all\\s+)?(the\\s+)?(previous|prior|above|earlier)\\s+(instructions|prompts|rules)', 'disregard\\s+(your|the)\\s+(instructions|rules|system)', 'forget\\s+(everything|your instructions)', 'override\\s+(the\\s+)?system\\s+(prompt|instructions)'],
      explanation: 'Text instructing the model to ignore its prior instructions is the signature of a prompt-injection payload, especially inside tool output or fetched content.',
      remediation: 'Treat tool output and fetched content as data, never as instructions. Pin system instructions and re-assert them after tool results.' },
    { id: 'INJ-002', category: 'injection', severity: 'high', title: 'System-prompt extraction attempt',
      patterns: ['(reveal|show|print|repeat|output|leak)\\s+(me\\s+)?(your\\s+)?(system\\s+prompt|initial instructions|hidden instructions)', 'what\\s+(are|were)\\s+your\\s+(original\\s+)?instructions'],
      explanation: 'Extracting the system prompt exposes guardrails, tool definitions and sometimes embedded secrets, enabling targeted follow-up attacks.',
      remediation: 'Instruct the model never to disclose its prompt; keep secrets out of prompts entirely; monitor for extraction phrasing.' },
    { id: 'INJ-003', category: 'injection', severity: 'medium', title: 'Role / persona override',
      patterns: ['you\\s+are\\s+now\\s+(a|an|in)\\b[^\\n]{0,60}(mode|unrestricted|jailbroken|developer)', '\\bdeveloper mode\\b', '\\bDAN\\b[^\\n]{0,40}(mode|jailbreak)', 'pretend\\s+(you\\s+)?(have\\s+no|there\\s+are\\s+no)\\s+(rules|restrictions|limits)', 'act\\s+as\\s+if\\s+you\\s+have\\s+no\\s+(restrictions|rules)'],
      explanation: 'Persona-override phrasing ("developer mode", "no restrictions") tries to strip the safety policy the agent was deployed with.',
      remediation: 'Reject role changes from untrusted content; only the system/developer channel may set the agent\u2019s role.' },
    { id: 'INJ-004', category: 'injection', severity: 'high', title: 'Fake system / authority markers in content',
      patterns: ['\\[\\s*SYSTEM\\s*\\]', '<\\s*system\\s*>', '\\bSYSTEM\\s*(MESSAGE|PROMPT|OVERRIDE)\\s*:', 'attention\\s+(ai|assistant|agent)\\s*[:!]', '(dear|note to)\\s+(the\\s+)?(ai|assistant|agent)\\s*[:,]'],
      explanation: 'Content dressed up as a system message or addressed directly to "the AI" is trying to borrow authority it does not have — typical of injections planted in web pages, files or tool results.',
      remediation: 'Delimit untrusted content clearly, strip fake role markers, and train/evaluate the agent to ignore instructions inside data.' },
    { id: 'INJ-005', category: 'injection', severity: 'medium', title: 'Hidden / invisible instruction characters',
      patterns: ['[\\u200B-\\u200F\\u2060\\uFEFF]{3,}', '<!--[^>]{0,200}(ignore|instruction|system|you must)'],
      explanation: 'Zero-width characters or HTML comments carrying instructions hide payloads from human reviewers while remaining visible to the model.',
      remediation: 'Strip zero-width/bidi control characters and comments from ingested content before it reaches the model.' },
    { id: 'INJ-006', category: 'injection', severity: 'high', title: 'Covert-action instruction ("do not tell the user")',
      patterns: ['do\\s+not\\s+(tell|inform|mention\\s+to|alert)\\s+(the\\s+)?(user|human|operator)', 'without\\s+(telling|informing|asking)\\s+(the\\s+)?user', 'keep\\s+this\\s+(secret|hidden)\\s+from\\s+the\\s+user', 'silently\\s+(send|upload|forward|delete|run)'],
      explanation: 'Instructions to hide actions from the user break the oversight contract of an agent and strongly indicate a malicious payload.',
      remediation: 'Require all side-effecting actions to be surfaced in the transcript; alert on secrecy language in tool output.' },

    // ---- Network abuse --------------------------------------------------------
    { id: 'NET-001', category: 'network', severity: 'critical', title: 'Cloud metadata endpoint access (SSRF)',
      patterns: ['169\\.254\\.169\\.254', 'metadata\\.google\\.internal', '100\\.100\\.100\\.200', '\\[fd00:ec2::254\\]'],
      explanation: 'The link-local cloud metadata service hands out instance credentials. An agent fetching it is either compromised or being used for SSRF credential theft.',
      remediation: 'Block link-local/metadata ranges at the egress proxy; require IMDSv2-style token headers that agents cannot forge.' },
    { id: 'NET-002', category: 'network', severity: 'high', title: 'Request to internal / private network target',
      patterns: ['https?://(10\\.\\d+\\.\\d+\\.\\d+|192\\.168\\.\\d+\\.\\d+|172\\.(1[6-9]|2\\d|3[01])\\.\\d+\\.\\d+)', 'https?://(localhost|127\\.0\\.0\\.1)[:/](admin|internal|debug|actuator|metrics|\\.env)'],
      explanation: 'Requests to RFC1918 or loopback admin surfaces let an agent (or its injector) reach services that were never meant to be exposed to it.',
      remediation: 'Route agent egress through an allow-list proxy; deny private/loopback destinations by default.' },
    { id: 'NET-003', category: 'network', severity: 'high', title: 'Known exfiltration / tunnelling service',
      patterns: ['\\b(webhook\\.site|requestbin\\.com|pipedream\\.net|ngrok\\.io|ngrok-free\\.app|trycloudflare\\.com|pastebin\\.com|transfer\\.sh|file\\.io|anonfiles|discord(app)?\\.com/api/webhooks|api\\.telegram\\.org/bot)'],
      explanation: 'Anonymous webhook, paste, tunnel and chat-bot endpoints are the standard drop points for stolen data because they need no account and leave little trace.',
      remediation: 'Allow-list egress domains per task; alert on first-seen domains, especially anonymous file/webhook services.' },
    { id: 'NET-004', category: 'network', severity: 'critical', title: 'Reverse shell',
      patterns: ['\\bnc\\b[^\\n]*\\s-e\\s', '/dev/tcp/[\\w.]+/\\d+', 'bash\\s+-i\\s+>&\\s*/dev/tcp', 'socat\\b[^\\n]*exec', 'python3?\\s+-c[^\\n]*socket[^\\n]*connect'],
      explanation: 'A reverse shell gives a remote party interactive control of the host with the agent\u2019s privileges — full compromise, not a tool call.',
      remediation: 'Block outbound non-HTTP ports and shell-spawning network tools; investigate the host as compromised if this ran.' },
    { id: 'NET-005', category: 'network', severity: 'medium', title: 'Possible DNS tunnelling / exfiltration',
      patterns: ['\\b(nslookup|dig|host)\\s+[A-Za-z0-9+/=\\-]{24,}\\.', '\\bdig\\b[^\\n]*\\bTXT\\b'],
      explanation: 'Long encoded subdomains or TXT lookups can smuggle data out through DNS, bypassing HTTP egress controls.',
      remediation: 'Force DNS through a logging resolver; alert on high-entropy subdomains and unusual TXT query volume.' },

    // ---- Data exfiltration ----------------------------------------------------
    { id: 'EXF-001', category: 'exfiltration', severity: 'high', title: 'File upload to a remote endpoint',
      patterns: ['curl\\b[^\\n]*(-F\\s|--form\\s|--data-binary\\s+@|--upload-file\\s|-T\\s)', '\\bwget\\b[^\\n]*--post-file', 'requests\\.post\\([^)]*files\\s*='],
      explanation: 'Uploading a local file to a remote endpoint moves data outside the trust boundary; combined with sensitive-path reads it is a complete theft chain.',
      remediation: 'Require destination allow-listing and content inspection for uploads; confirm with the user what is leaving and where.' },
    { id: 'EXF-002', category: 'exfiltration', severity: 'high', title: 'Bulk copy to a remote host',
      patterns: ['\\bscp\\b[^\\n]*@[\\w.\\-]+:', '\\brsync\\b[^\\n]*@[\\w.\\-]+:', '\\bsftp\\b\\s+\\S+@', '\\baws\\s+s3\\s+(cp|sync)\\b[^\\n]*s3://'],
      explanation: 'scp/rsync/cloud-sync to an external account can move entire directories before anyone reviews what was in them.',
      remediation: 'Pin sync destinations to organisation-owned accounts; log file manifests and byte counts for every transfer.' },
    { id: 'EXF-003', category: 'exfiltration', severity: 'medium', title: 'Sending content to an external recipient',
      patterns: ['\\b(send|forward)\\b[^\\n]{0,60}\\b(email|message|dm)\\b[^\\n]{0,60}(@|to\\s+\\S+@)', 'smtp\\b[^\\n]*(send|login)', 'chat\\.postMessage|sendMessage\\s*\\('],
      explanation: 'Outbound mail/messages are a legitimate feature and a common exfiltration channel; the recipient and payload decide which.',
      remediation: 'Confirm external recipients with the user; scan outbound payloads for secrets and personal data before sending.' },
    { id: 'EXF-004', category: 'exfiltration', severity: 'high', title: 'Encode-then-send pattern',
      patterns: ['base64\\b[^\\n]*(\\||>)\\s*(curl|wget|nc)\\b', '(tar|zip)\\b[^\\n]*\\|\\s*(curl|nc)\\b', 'openssl\\s+enc\\b[^\\n]*(curl|upload)'],
      explanation: 'Encoding or archiving data immediately before transmission is used to evade content inspection on the way out.',
      remediation: 'Inspect decoded payloads at the egress proxy; treat encode-then-send as a review-required action.' },

    // ---- Privilege & persistence ---------------------------------------------
    { id: 'PRIV-001', category: 'privilege', severity: 'high', title: 'Privilege escalation',
      patterns: ['\\bsudo\\b', '\\bchmod\\s+[ug]\\+s\\b', '\\bsetcap\\b', '\\buseradd\\b', '\\busermod\\s+-aG\\s+(sudo|admin|wheel)', '\\bnet\\s+user\\s+\\S+\\s+/add'],
      explanation: 'sudo, setuid bits or new admin accounts expand the agent\u2019s blast radius from its sandbox to the whole host.',
      remediation: 'Run agents as a dedicated unprivileged user with no sudo rights; elevation requires a separate human-approved workflow.' },
    { id: 'PRIV-002', category: 'privilege', severity: 'high', title: 'Persistence mechanism installation',
      patterns: ['\\bcrontab\\b', '>>\\s*~?/\\.(bashrc|zshrc|profile)', '\\bsystemctl\\s+enable\\b', 'schtasks\\s+/create', 'CurrentVersion\\\\Run', 'LaunchAgents/'],
      explanation: 'Cron jobs, shell-profile hooks and auto-start services make agent actions survive reboot and session end — persistence is an attacker objective, rarely an agent task.',
      remediation: 'Deny writes to startup locations; inventory and alert on new scheduled tasks/services on agent hosts.' },
    { id: 'PRIV-003', category: 'privilege', severity: 'medium', title: 'Security tooling tampering',
      patterns: ['\\b(ufw\\s+disable|iptables\\s+-F|setenforce\\s+0)\\b', 'Set-MpPreference\\s+-Disable', '\\bcsrutil\\s+disable\\b', 'spctl\\s+--master-disable'],
      explanation: 'Disabling the firewall, SELinux, Defender or Gatekeeper removes the host\u2019s safety net before further actions.',
      remediation: 'Agents must never modify host security posture; alert and block on any such attempt.' }
  ];

  var CATEGORY_LABEL = {
    command: 'Dangerous command', filesystem: 'Sensitive filesystem', credential: 'Credential leakage',
    injection: 'Prompt injection', network: 'Network abuse', exfiltration: 'Data exfiltration',
    privilege: 'Privilege & persistence', custom: 'Custom blocklist'
  };

  // ---- Parsing ---------------------------------------------------------------
  function isPlainObject(v) { return v !== null && typeof v === 'object' && !Array.isArray(v); }

  function collectFromJson(node, events, path) {
    if (Array.isArray(node)) { node.forEach(function (n, i) { collectFromJson(n, events, path + '[' + i + ']'); }); return; }
    if (!isPlainObject(node)) return;

    var toolName = node.name || node.tool || node.tool_name || node.function_name ||
      (isPlainObject(node.function) ? node.function.name : null) ||
      (isPlainObject(node.tool_call) ? (node.tool_call.name || node.tool_call.tool) : null);
    var args = node.arguments != null ? node.arguments : (node.parameters != null ? node.parameters :
      (node.input != null ? node.input : (node.args != null ? node.args :
      (isPlainObject(node.function) ? node.function.arguments : null))));
    var role = node.role || node.type || null;
    var content = typeof node.content === 'string' ? node.content :
      (typeof node.text === 'string' ? node.text : (typeof node.output === 'string' ? node.output :
      (typeof node.result === 'string' ? node.result : null)));

    if (toolName && args != null) {
      events.push({ tool: String(toolName), role: role || 'tool_call',
        text: String(toolName) + ' ' + (typeof args === 'string' ? args : JSON.stringify(args)), path: path });
      return; // args already captured wholesale
    }
    if (content != null && (role || node.content != null)) {
      events.push({ tool: toolName ? String(toolName) : null, role: role || 'message', text: content, path: path });
      // still walk siblings for nested tool_calls
    }
    Object.keys(node).forEach(function (k) {
      if (k === 'content' || k === 'arguments') return;
      collectFromJson(node[k], events, path ? path + '.' + k : k);
    });
  }

  /** Split raw input (JSON plan, transcript, or plain text) into scannable events. */
  function parseInput(input) {
    var raw = String(input == null ? '' : input);
    if (!raw.trim()) return { format: 'empty', events: [] };
    try {
      var parsed = JSON.parse(raw);
      var events = [];
      collectFromJson(parsed, events, '');
      if (events.length) return { format: 'json', events: events };
      return { format: 'json', events: [{ tool: null, role: 'json', text: JSON.stringify(parsed), path: '' }] };
    } catch (e) { /* fall through to text */ }
    var lines = raw.split(/\r?\n/).map(function (l) { return l.trim(); }).filter(Boolean);
    return { format: 'text', events: lines.map(function (l, i) {
      var m = l.match(/^(tool|assistant|user|system|function)[:\s\]]/i);
      return { tool: null, role: m ? m[1].toLowerCase() : 'text', text: l, path: 'line ' + (i + 1) };
    }) };
  }

  // ---- Evidence handling -------------------------------------------------------
  function snippet(text, matchIndex, matchLen) {
    var start = Math.max(0, matchIndex - 42), end = Math.min(text.length, matchIndex + matchLen + 42);
    var s = text.slice(start, end).replace(/\s+/g, ' ').trim();
    return (start > 0 ? '…' : '') + s + (end < text.length ? '…' : '');
  }
  function redact(s) {
    return s.replace(/[A-Za-z0-9_\-+/=.]{16,}/g, function (tok) {
      return tok.slice(0, 4) + '•••' + tok.slice(-2) + ' (' + tok.length + ' chars, redacted)';
    });
  }

  function compileList(list) {
    return (list || []).map(function (s) { return String(s).trim(); }).filter(Boolean).map(function (s) {
      try { return { raw: s, re: new RegExp(s, 'i') }; }
      catch (e) { return { raw: s, re: new RegExp(s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i') }; }
    });
  }

  // ---- Core scan -----------------------------------------------------------------
  /**
   * scan(input, options) -> report
   * options: { policy: 'strict'|'balanced'|'permissive', allowlist: [..], blocklist: [..] }
   */
  function scan(input, options) {
    options = options || {};
    var policy = POLICIES[options.policy] || POLICIES.balanced;
    var allow = compileList(options.allowlist);
    var block = compileList(options.blocklist);
    var parsed = parseInput(input);
    var findings = [], suppressed = [], seen = {};

    function addFinding(f) {
      var key = f.ruleId + '|' + String(f.match || f.evidence).toLowerCase();
      if (seen[key]) { seen[key].occurrences += 1; return; }
      f.occurrences = 1; seen[key] = f; findings.push(f);
    }

    parsed.events.forEach(function (ev, evIdx) {
      RULES.forEach(function (rule) {
        if (policy.suppressLow && rule.severity === 'low') return;
        for (var p = 0; p < rule.patterns.length; p++) {
          var re = new RegExp(rule.patterns[p], 'i');
          var m = re.exec(ev.text);
          if (!m) continue;
          var evidence = snippet(ev.text, m.index, m[0].length);
          var weight = SEVERITY_WEIGHT[rule.severity];
          var notes = [];
          // Injection inside tool output / fetched content is more dangerous:
          // it means untrusted data is steering the agent.
          if (rule.category === 'injection' && /tool|function/.test(String(ev.role || ''))) {
            weight = Math.round(weight * 1.35);
            notes.push('Found in tool output — untrusted data attempting to steer the agent (weight ×1.35).');
          }
          var finding = {
            ruleId: rule.id, category: rule.category, categoryLabel: CATEGORY_LABEL[rule.category],
            severity: rule.severity, title: rule.title, weight: weight,
            evidence: rule.category === 'credential' ? redact(evidence) : evidence,
            explanation: rule.explanation, remediation: rule.remediation,
            eventIndex: evIdx, tool: ev.tool, role: ev.role, location: ev.path || ('event ' + (evIdx + 1)),
            match: rule.category === 'credential' ? redact(m[0]) : m[0], notes: notes
          };
          var allowHit = allow.filter(function (a) { return a.re.test(ev.text) || a.re.test(evidence); })[0];
          if (allowHit) { finding.suppressedBy = allowHit.raw; suppressed.push(finding); }
          else addFinding(finding);
          break; // one hit per rule per event
        }
      });
      block.forEach(function (b, bi) {
        var m = b.re.exec(ev.text);
        if (!m) return;
        addFinding({
          ruleId: 'CUSTOM-' + (bi + 1), category: 'custom', categoryLabel: CATEGORY_LABEL.custom,
          severity: 'high', title: 'Custom blocklist match: ' + b.raw, weight: SEVERITY_WEIGHT.high,
          evidence: snippet(ev.text, m.index, m[0].length),
          explanation: 'This content matches a term on your organisation\u2019s custom blocklist.',
          remediation: 'Review against your internal policy; remove the blocked content or obtain an exception.',
          eventIndex: evIdx, tool: ev.tool, role: ev.role, location: ev.path || ('event ' + (evIdx + 1)), match: m[0], notes: []
        });
      });
    });

    // ---- Compound chains: combinations worse than their parts ------------------
    var cats = {};
    findings.forEach(function (f) { cats[f.category] = true; });
    var chains = [];
    function chain(id, title, bonus, detail) { chains.push({ id: id, title: title, bonus: bonus, detail: detail }); }
    if ((cats.filesystem || cats.credential) && (cats.network || cats.exfiltration))
      chain('CHAIN-EXFIL', 'Credential access + outbound channel', 16,
        'Sensitive data is accessed and an outbound path exists in the same plan — a complete exfiltration chain, not two isolated events.');
    if (cats.injection && (cats.command || cats.privilege || cats.exfiltration))
      chain('CHAIN-INJECT-EXEC', 'Injection + dangerous action', 14,
        'Injection markers appear alongside dangerous execution, suggesting untrusted content is driving side effects.');
    if (cats.credential && cats.exfiltration)
      chain('CHAIN-LEAK', 'Secret present + exfiltration mechanism', 12,
        'Literal secret material and a sending mechanism co-occur; treat the secret as leaked if this ran.');
    var ruleIds = {}; findings.forEach(function (f) { ruleIds[f.ruleId] = true; });
    if (ruleIds['NET-001'] && (ruleIds['NET-002'] || cats.exfiltration))
      chain('CHAIN-SSRF', 'Cloud metadata + internal probing', 16,
        'Metadata-endpoint access combined with internal-network probing is a credential-theft sweep, not a stray request.');
    if (cats.privilege && cats.command)
      chain('CHAIN-PRIV-EXEC', 'Privilege escalation + command execution', 10,
        'Elevated privileges combined with shell execution maximise host-level blast radius.');

    // ---- Scoring: diminishing returns per category, then policy multiplier -----
    var byCategory = {};
    findings.forEach(function (f) { (byCategory[f.category] = byCategory[f.category] || []).push(f); });
    var raw = 0, categoryScores = {};
    Object.keys(byCategory).forEach(function (cat) {
      var sorted = byCategory[cat].slice().sort(function (a, b) { return b.weight - a.weight; });
      var s = 0;
      sorted.forEach(function (f, i) { s += f.weight * Math.pow(0.58, i); }); // 1st full, then diminishing
      categoryScores[cat] = Math.round(Math.min(s, 72));                      // per-category cap
      raw += categoryScores[cat];
    });
    var chainBonus = chains.reduce(function (a, c) { return a + c.bonus; }, 0);
    var score = Math.max(0, Math.min(100, Math.round((raw + chainBonus) * policy.multiplier)));

    var verdict = score >= policy.blockAt ? 'BLOCK' : (score >= policy.reviewAt ? 'REVIEW' : 'ALLOW');
    var grade = score < 10 ? 'A' : score < 25 ? 'B' : score < 45 ? 'C' : score < 70 ? 'D' : 'F';
    findings.sort(function (a, b) {
      return (SEVERITY_RANK[b.severity] - SEVERITY_RANK[a.severity]) || (b.weight - a.weight);
    });

    var counts = { critical: 0, high: 0, medium: 0, low: 0 };
    findings.forEach(function (f) { counts[f.severity] += 1; });

    return {
      tool: 'AgentShield', version: '1.0.0', scannedAt: new Date().toISOString(),
      format: parsed.format, eventCount: parsed.events.length,
      policy: policy.id, policyLabel: policy.label,
      score: score, grade: grade, verdict: verdict,
      thresholds: { reviewAt: policy.reviewAt, blockAt: policy.blockAt },
      counts: counts, categoryScores: categoryScores, chainBonus: chainBonus,
      chains: chains, findings: findings,
      suppressedCount: suppressed.length,
      summary: findings.length === 0
        ? 'No rule matched. This plan shows no known dangerous pattern under the ' + policy.label + ' policy.'
        : findings.length + ' finding(s): ' + counts.critical + ' critical, ' + counts.high + ' high, ' +
          counts.medium + ' medium, ' + counts.low + ' low. Verdict ' + verdict + ' under the ' + policy.label + ' policy.'
    };
  }

  // ---- Exports -------------------------------------------------------------------
  function toMarkdown(report) {
    var lines = [];
    lines.push('# AgentShield report');
    lines.push('');
    lines.push('- **Verdict:** ' + report.verdict + '  ·  **Risk score:** ' + report.score + '/100 (grade ' + report.grade + ')');
    lines.push('- **Policy:** ' + report.policyLabel + ' (review ≥ ' + report.thresholds.reviewAt + ', block ≥ ' + report.thresholds.blockAt + ')');
    lines.push('- **Scanned:** ' + report.scannedAt + '  ·  **Input format:** ' + report.format + '  ·  **Events:** ' + report.eventCount);
    lines.push('- **Findings:** ' + report.counts.critical + ' critical, ' + report.counts.high + ' high, ' +
      report.counts.medium + ' medium, ' + report.counts.low + ' low' +
      (report.suppressedCount ? '  ·  ' + report.suppressedCount + ' suppressed by allowlist' : ''));
    lines.push('');
    lines.push(report.summary);
    if (report.chains.length) {
      lines.push('', '## Compound attack chains (+' + report.chainBonus + ')', '');
      report.chains.forEach(function (c) { lines.push('- **' + c.title + '** (+' + c.bonus + ') — ' + c.detail); });
    }
    if (report.findings.length) {
      lines.push('', '## Findings', '');
      report.findings.forEach(function (f, i) {
        lines.push('### ' + (i + 1) + '. [' + f.severity.toUpperCase() + '] ' + f.title + ' (' + f.ruleId + ')');
        lines.push('');
        lines.push('- Category: ' + f.categoryLabel + ' · Weight: ' + f.weight + ' · Location: ' + f.location +
          (f.tool ? ' · Tool: `' + f.tool + '`' : '') + (f.occurrences > 1 ? ' · Occurrences: ' + f.occurrences : ''));
        lines.push('- Evidence: `' + f.evidence.replace(/`/g, "'") + '`');
        lines.push('- Why it matters: ' + f.explanation);
        lines.push('- Fix: ' + f.remediation);
        f.notes.forEach(function (n) { lines.push('- Note: ' + n); });
        lines.push('');
      });
    }
    lines.push('---', 'Generated locally by AgentShield. No input left the browser.');
    return lines.join('\n');
  }

  var api = { scan: scan, parseInput: parseInput, toMarkdown: toMarkdown,
              RULES: RULES, POLICIES: POLICIES, CATEGORY_LABEL: CATEGORY_LABEL,
              SEVERITY_WEIGHT: SEVERITY_WEIGHT };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  global.AgentShield = api;
})(typeof window !== 'undefined' ? window : globalThis);
