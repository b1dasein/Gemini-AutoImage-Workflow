// ============================================================
// Gemini 图生图助手 - Content Script (v2)
// 基于实际 Gemini DOM 结构适配
// ============================================================

(function () {
  'use strict';

  // 防止重复注入
  if (document.getElementById('gai-panel')) return;

  // ======================== 状态 ========================
  const state = {
    files: [],           // { file: File, name: string, status: 'pending'|'processing'|'done'|'error' }
    isRunning: false,
    isPaused: false,
    currentIndex: 0,
    prompt: '',
    delay: 5,            // 两次生成间隔（秒）
    autoDownload: true,
    downloadPrefix: 'gemini_',
    downloadCounter: 1,
  };

  // ======================== UI 构建 ========================
  function createPanel() {
    const panel = document.createElement('div');
    panel.id = 'gai-panel';
    panel.innerHTML = `
      <div id="gai-header">
        <div id="gai-header-title">🎨 图生图助手</div>
        <div id="gai-header-actions">
          <button id="gai-btn-min" title="最小化">−</button>
          <button id="gai-btn-close" title="关闭面板">✕</button>
        </div>
      </div>
      <div id="gai-body">
        <!-- 图片上传区 -->
        <div class="gai-section">
          <div class="gai-section-title">📁 图片队列</div>
          <div id="gai-dropzone">
            <div class="icon">📂</div>
            <div>点击或拖拽图片到这里</div>
            <div class="hint">支持 JPG / PNG / WebP，可多选</div>
            <input type="file" id="gai-file-input" multiple accept="image/*" style="display:none" />
          </div>
          <div id="gai-file-list"></div>
        </div>

        <!-- 提示词 -->
        <div class="gai-section">
          <div class="gai-section-title">✏️ 提示词</div>
          <div class="gai-input-group">
            <textarea id="gai-prompt" placeholder="输入提示词，如：将这张图转换为赛博朋克风格..."></textarea>
          </div>
        </div>

        <!-- 设置 -->
        <div class="gai-section">
          <div class="gai-section-title">⚙️ 设置</div>
          <div class="gai-setting-row" style="margin-bottom: 6px;">
            <label>生成间隔（秒）</label>
            <input type="number" id="gai-delay" value="5" min="3" max="60" />
          </div>
          <div class="gai-setting-row" style="margin-bottom: 6px;">
            <label>文件名前缀</label>
            <input type="text" id="gai-prefix" value="gemini_" style="width:120px" />
          </div>
          <div class="gai-setting-row">
            <label>自动下载生成图</label>
            <input type="checkbox" id="gai-auto-download" checked />
          </div>
        </div>

        <!-- 进度 -->
        <div class="gai-section" id="gai-progress-section">
          <div class="gai-section-title">📊 进度</div>
          <div id="gai-progress-bar-container">
            <div id="gai-progress-bar"></div>
          </div>
          <div id="gai-progress-text">准备中...</div>
        </div>

        <!-- 日志 -->
        <div class="gai-section">
          <div class="gai-section-title">📋 日志</div>
          <div id="gai-log"></div>
        </div>
      </div>

      <div id="gai-footer">
        <button class="gai-btn gai-btn-primary" id="gai-btn-start">▶ 开始</button>
        <button class="gai-btn gai-btn-secondary" id="gai-btn-pause" style="display:none">⏸ 暂停</button>
        <button class="gai-btn gai-btn-danger" id="gai-btn-stop" style="display:none">⏹ 停止</button>
      </div>
    `;
    document.body.appendChild(panel);
    initDrag(panel);
    bindEvents();
    loadSettings();
    log('面板已加载，等待操作...', 'info');
  }

  // ======================== 拖拽移动 ========================
  function initDrag(panel) {
    const header = panel.querySelector('#gai-header');
    let isDragging = false, offsetX, offsetY;

    header.addEventListener('mousedown', (e) => {
      if (e.target.tagName === 'BUTTON') return;
      isDragging = true;
      offsetX = e.clientX - panel.getBoundingClientRect().left;
      offsetY = e.clientY - panel.getBoundingClientRect().top;
      document.body.style.userSelect = 'none';
    });

    document.addEventListener('mousemove', (e) => {
      if (!isDragging) return;
      panel.style.left = (e.clientX - offsetX) + 'px';
      panel.style.top = (e.clientY - offsetY) + 'px';
      panel.style.right = 'auto';
    });

    document.addEventListener('mouseup', () => {
      isDragging = false;
      document.body.style.userSelect = '';
    });
  }

  // ======================== 事件绑定 ========================
  function bindEvents() {
    // 最小化
    document.getElementById('gai-btn-min').addEventListener('click', () => {
      const panel = document.getElementById('gai-panel');
      panel.classList.toggle('minimized');
    });

    // 点击最小化的圆恢复
    document.getElementById('gai-panel').addEventListener('click', (e) => {
      const panel = document.getElementById('gai-panel');
      if (panel.classList.contains('minimized')) {
        panel.classList.remove('minimized');
      }
    });

    // 关闭
    document.getElementById('gai-btn-close').addEventListener('click', () => {
      document.getElementById('gai-panel').remove();
    });

    // 文件拖拽
    const dropzone = document.getElementById('gai-dropzone');
    const fileInput = document.getElementById('gai-file-input');

    dropzone.addEventListener('click', () => fileInput.click());

    dropzone.addEventListener('dragover', (e) => {
      e.preventDefault();
      dropzone.classList.add('drag-over');
    });

    dropzone.addEventListener('dragleave', () => {
      dropzone.classList.remove('drag-over');
    });

    dropzone.addEventListener('drop', (e) => {
      e.preventDefault();
      dropzone.classList.remove('drag-over');
      addFiles(e.dataTransfer.files);
    });

    fileInput.addEventListener('change', (e) => {
      addFiles(e.target.files);
      fileInput.value = '';
    });

    // 开始按钮
    document.getElementById('gai-btn-start').addEventListener('click', startProcessing);
    document.getElementById('gai-btn-pause').addEventListener('click', togglePause);
    document.getElementById('gai-btn-stop').addEventListener('click', stopProcessing);
  }

  // ======================== 文件管理 ========================
  function addFiles(fileList) {
    for (const file of fileList) {
      if (!file.type.startsWith('image/')) {
        log(`跳过非图片文件: ${file.name}`, 'warn');
        continue;
      }
      state.files.push({ file, name: file.name, status: 'pending' });
    }
    renderFileList();
    log(`已添加 ${fileList.length} 个文件，队列共 ${state.files.length} 个`, 'info');
  }

  function renderFileList() {
    const list = document.getElementById('gai-file-list');
    list.innerHTML = state.files.map((f, i) => {
      const statusText = {
        pending: '等待中',
        processing: '处理中...',
        done: '✓ 完成',
        error: '✗ 失败'
      }[f.status];
      return `
        <div class="gai-file-item">
          <span class="name" title="${f.name}">${f.name}</span>
          <span class="status ${f.status}">${statusText}</span>
          ${f.status === 'pending' ? `<button class="remove-btn" data-index="${i}" title="移除">✕</button>` : ''}
        </div>
      `;
    }).join('');

    // 绑定移除按钮
    list.querySelectorAll('.remove-btn').forEach(btn => {
      btn.addEventListener('click', (e) => {
        const idx = parseInt(e.target.dataset.index);
        state.files.splice(idx, 1);
        renderFileList();
      });
    });
  }

  // ======================== 核心流程 ========================
  async function startProcessing() {
    state.prompt = document.getElementById('gai-prompt').value.trim();
    state.delay = parseInt(document.getElementById('gai-delay').value) || 5;
    state.autoDownload = document.getElementById('gai-auto-download').checked;
    state.downloadPrefix = document.getElementById('gai-prefix').value || 'gemini_';

    if (state.files.length === 0) {
      log('请先添加图片', 'error');
      return;
    }
    if (!state.prompt) {
      log('请输入提示词', 'error');
      return;
    }

    saveSettings();

    state.isRunning = true;
    state.isPaused = false;
    state.currentIndex = state.files.findIndex(f => f.status === 'pending');
    if (state.currentIndex === -1) {
      state.files.forEach(f => f.status = 'pending');
      state.currentIndex = 0;
      renderFileList();
    }

    toggleButtons(true);
    showProgress(true);
    log('开始处理...', 'info');

    for (let i = state.currentIndex; i < state.files.length; i++) {
      if (!state.isRunning) break;

      while (state.isPaused) {
        await sleep(500);
        if (!state.isRunning) break;
      }
      if (!state.isRunning) break;

      state.currentIndex = i;
      const fileItem = state.files[i];
      fileItem.status = 'processing';
      renderFileList();
      updateProgress(i, state.files.length);
      log(`[${i + 1}/${state.files.length}] 处理: ${fileItem.name}`, 'info');

      try {
        // 记录当前已有的生成图数量（发送前的基线）
        const baselineImgCount = countGeneratedImages();
        log(`当前已有 ${baselineImgCount} 张生成图`, 'info');

        // 1. 上传图片到输入框
        await uploadImage(fileItem.file);
        await sleep(1500);

        // 2. 输入提示词并发送
        await typeAndSend(state.prompt);

        // 3. 等待生成完成（基于发送前的基线数量）
        log('等待 Gemini 生成...', 'info');
        const generatedImgUrl = await waitForGeneration(baselineImgCount);

        if (generatedImgUrl && state.autoDownload) {
          // 4. 下载生成的图片
          const filename = `${state.downloadPrefix}${String(state.downloadCounter).padStart(3, '0')}.png`;
          await downloadImage(generatedImgUrl, filename);
          state.downloadCounter++;
          log(`已下载: ${filename}`, 'success');
        }

        fileItem.status = 'done';
        log(`✓ ${fileItem.name} 处理完成`, 'success');
      } catch (err) {
        fileItem.status = 'error';
        log(`✗ ${fileItem.name} 失败: ${err.message}`, 'error');
      }

      renderFileList();

      // 间隔等待
      if (i < state.files.length - 1 && state.isRunning) {
        log(`等待 ${state.delay} 秒后处理下一张...`, 'info');
        await sleep(state.delay * 1000);
      }
    }

    state.isRunning = false;
    toggleButtons(false);
    updateProgress(state.files.length, state.files.length);
    log('全部处理完成！', 'success');
  }

  function togglePause() {
    state.isPaused = !state.isPaused;
    const btn = document.getElementById('gai-btn-pause');
    btn.textContent = state.isPaused ? '▶ 继续' : '⏸ 暂停';
    log(state.isPaused ? '已暂停' : '已继续', 'warn');
  }

  function stopProcessing() {
    state.isRunning = false;
    state.isPaused = false;
    toggleButtons(false);
    log('已停止', 'warn');
  }

  // ======================== Gemini 页面交互 ========================

  // 上传图片：通过剪贴板粘贴到 Quill 编辑器
  async function uploadImage(file) {
    const inputArea = findInputArea();
    if (!inputArea) {
      throw new Error('找不到 Gemini 输入框');
    }

    // 聚焦输入框
    inputArea.focus();
    await sleep(300);

    // 通过 ClipboardEvent paste 注入文件
    const dataTransfer = new DataTransfer();
    dataTransfer.items.add(file);

    const pasteEvent = new ClipboardEvent('paste', {
      bubbles: true,
      cancelable: true,
      clipboardData: dataTransfer
    });
    inputArea.dispatchEvent(pasteEvent);

    // 等待输入区出现图片预览缩略图（.image-preview 80x80）
    log('等待图片上传预览...', 'info');
    await waitForElement('.image-preview img', 8000)
      .then(() => log('图片预览已出现', 'info'))
      .catch(async () => {
        log('粘贴方式未生效，尝试 input[type=file] 方式...', 'warn');
        // 备用方案：找隐藏的 file input
        await uploadViaFileInput(file);
      });
  }

  // 备用上传方式：找到隐藏的 file input 并注入
  async function uploadViaFileInput(file) {
    // Gemini 页面通常有隐藏的 input[type=file]
    const fileInputs = document.querySelectorAll('input[type="file"]');
    // 排除我们自己的 input
    const geminiFileInput = Array.from(fileInputs).find(
      inp => inp.id !== 'gai-file-input'
    );

    if (geminiFileInput) {
      const dataTransfer = new DataTransfer();
      dataTransfer.items.add(file);
      geminiFileInput.files = dataTransfer.files;
      geminiFileInput.dispatchEvent(new Event('change', { bubbles: true }));
      await sleep(2000);
      log('通过 file input 上传', 'info');
    } else {
      // 第三方案：点击上传按钮触发 file dialog
      // 找到附件/上传按钮
      const uploadBtn = findUploadButton();
      if (uploadBtn) {
        log('找到上传按钮，但需手动选择文件', 'warn');
        throw new Error('自动上传失败，请检查页面状态');
      }
      throw new Error('找不到文件上传入口');
    }
  }

  // 输入提示词并发送
  async function typeAndSend(prompt) {
    const inputArea = findInputArea();
    if (!inputArea) {
      throw new Error('找不到 Gemini 输入框');
    }

    // 聚焦 Quill 编辑器
    inputArea.focus();
    await sleep(300);

    // 在编辑器末尾插入文本
    const selection = window.getSelection();
    const range = document.createRange();
    range.selectNodeContents(inputArea);
    range.collapse(false);
    selection.removeAllRanges();
    selection.addRange(range);

    // 使用 execCommand 插入文本（保持 Quill 状态同步）
    document.execCommand('insertText', false, prompt);
    await sleep(500);

    // 触发 input 事件确保 Quill 感知到变化
    inputArea.dispatchEvent(new Event('input', { bubbles: true }));
    await sleep(500);

    // ========== 发送消息 ==========
    // Gemini 在输入内容后会显示发送按钮
    // 多种方式尝试发送
    let sent = false;

    // 方案 1：Enter 键 —— 在 Gemini 的 Quill 中 Enter = 发送
    // 需要模拟完整的键盘事件序列
    log('尝试 Enter 键发送...', 'info');
    const enterOpts = {
      key: 'Enter',
      code: 'Enter',
      keyCode: 13,
      which: 13,
      bubbles: true,
      cancelable: true,
      composed: true
    };
    inputArea.dispatchEvent(new KeyboardEvent('keydown', enterOpts));
    inputArea.dispatchEvent(new KeyboardEvent('keypress', enterOpts));
    inputArea.dispatchEvent(new KeyboardEvent('keyup', enterOpts));
    await sleep(1500);

    // 检查消息是否已发送（输入框是否被清空 / ql-blank 类是否恢复）
    if (inputArea.classList.contains('ql-blank') || inputArea.textContent.trim() === '') {
      sent = true;
      log('Enter 键发送成功', 'success');
    }

    // 方案 2：如果 Enter 没生效，找发送按钮
    if (!sent) {
      log('Enter 键未生效，查找发送按钮...', 'warn');

      // 遍历页面上所有按钮，记录信息用于调试
      const allBtns = document.querySelectorAll('button:not([disabled])');
      const candidateBtns = [];
      allBtns.forEach(btn => {
        if (btn.closest('#gai-panel')) return;
        const rect = btn.getBoundingClientRect();
        // 只看页面下半部分、可见的按钮
        if (rect.width > 0 && rect.height > 0 && rect.top > window.innerHeight * 0.5) {
          candidateBtns.push({
            el: btn,
            label: btn.getAttribute('aria-label') || '',
            cls: btn.className || '',
            text: btn.textContent.trim().slice(0, 20),
            rect: rect
          });
        }
      });

      log(`底部区域找到 ${candidateBtns.length} 个按钮`, 'info');
      candidateBtns.forEach((b, i) => {
        log(`  按钮${i}: label="${b.label}" class="${b.cls.slice(0,40)}" text="${b.text}" x=${Math.round(b.rect.x)}`, 'info');
      });

      // 找最右侧的按钮（通常是发送按钮）
      if (candidateBtns.length > 0) {
        candidateBtns.sort((a, b) => b.rect.right - a.rect.right);
        const sendBtn = candidateBtns[0].el;
        log(`点击最右侧按钮: label="${candidateBtns[0].label}" class="${candidateBtns[0].cls.slice(0,40)}"`, 'info');

        // 使用 MouseEvent 代替 .click()（对 Angular 应用更可靠）
        sendBtn.dispatchEvent(new MouseEvent('click', {
          bubbles: true, cancelable: true, view: window
        }));
        await sleep(1500);

        if (inputArea.classList.contains('ql-blank') || inputArea.textContent.trim() === '') {
          sent = true;
          log('按钮点击发送成功', 'success');
        }
      }
    }

    // 方案 3：如果还没发送，尝试 form submit 或直接触发 Angular 事件
    if (!sent) {
      log('按钮点击也未生效，尝试 form submit...', 'warn');
      const form = inputArea.closest('form');
      if (form) {
        form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
        await sleep(1500);
      }

      // 最后尝试：模拟 Ctrl+Enter / Cmd+Enter
      inputArea.focus();
      inputArea.dispatchEvent(new KeyboardEvent('keydown', {
        key: 'Enter',
        code: 'Enter',
        keyCode: 13,
        which: 13,
        bubbles: true,
        cancelable: true,
        composed: true,
        metaKey: true  // Cmd key on Mac
      }));
      await sleep(1000);
    }

    // 最终检查
    await sleep(500);
    const finalCheck = inputArea.classList.contains('ql-blank') || inputArea.textContent.trim() === '';
    if (finalCheck) {
      log('消息已发送', 'success');
    } else {
      log('警告：输入框未清空，消息可能未成功发送', 'error');
      log('输入框内容: ' + inputArea.textContent.trim().slice(0, 50), 'warn');
    }
  }

  // 等待生成完成并返回生成图的 URL
  // baselineCount: 发送前已有的生成图数量
  async function waitForGeneration(baselineCount, timeout = 180000) {
    const startTime = Date.now();

    while (Date.now() - startTime < timeout) {
      if (!state.isRunning) throw new Error('用户停止');
      await sleep(3000);

      const currentCount = countGeneratedImages();
      const elapsed = Math.round((Date.now() - startTime) / 1000);

      // 检查是否有新的生成图（class 包含 "image" 和 "loaded"）
      if (currentCount > baselineCount) {
        log(`检测到新生成图片！(${elapsed}s)`, 'success');
        await sleep(2000); // 等待图片完全渲染和 loaded 类添加
        const imgUrl = getLatestGeneratedImage();
        if (imgUrl) return imgUrl;
      }

      // 每 15 秒输出一次等待状态
      if (elapsed % 15 === 0 && elapsed > 0) {
        log(`仍在等待生成... (${elapsed}s)`, 'info');
      }
    }

    throw new Error(`等待生成超时（${timeout / 1000}秒）`);
  }

  // ======================== DOM 查找辅助 ========================

  // 找到 Gemini 的 Quill 编辑器输入框
  function findInputArea() {
    // 精确匹配：Gemini 使用 Quill 编辑器
    // class: "ql-editor textarea new-input-ui"
    const qlEditor = document.querySelector('.ql-editor.textarea');
    if (qlEditor && isVisible(qlEditor)) return qlEditor;

    // 备选
    const fallbacks = [
      '.ql-editor',
      'div[contenteditable="true"]',
    ];
    for (const sel of fallbacks) {
      const el = document.querySelector(sel);
      if (el && isVisible(el) && !el.closest('#gai-panel')) return el;
    }
    return null;
  }

  // 找发送按钮
  // Gemini 的发送按钮没有标准 aria-label，需要在输入区域附近查找
  function findSendButton() {
    // 策略 1：在输入框容器的兄弟/父级中找按钮
    const inputArea = document.querySelector('.ql-editor.textarea');
    if (inputArea) {
      // 向上查找到 input bar 容器
      let container = inputArea.closest('.input-area-container') ||
                      inputArea.closest('.text-input-field_textarea')?.parentElement?.parentElement;

      if (!container) {
        // 再尝试更通用的方式：从 ql-editor 向上找几层
        container = inputArea.parentElement?.parentElement?.parentElement?.parentElement;
      }

      if (container) {
        // 在容器中找所有可见、非禁用的按钮
        const buttons = container.querySelectorAll('button:not([disabled])');
        for (const btn of buttons) {
          // 跳过我们面板的按钮
          if (btn.closest('#gai-panel')) continue;
          // 找包含 SVG 的按钮（图标按钮，通常是发送按钮）
          if (btn.querySelector('svg, mat-icon, .icon') && isVisible(btn)) {
            // 排除明显不是发送的按钮（如附件、麦克风等）
            const label = (btn.getAttribute('aria-label') || '').toLowerCase();
            if (label.includes('attach') || label.includes('mic') ||
                label.includes('附件') || label.includes('麦克风')) continue;
            return btn;
          }
        }
      }
    }

    // 策略 2：全局搜索特定 aria-label
    const labelSelectors = [
      'button[aria-label*="Send"]',
      'button[aria-label*="send"]',
      'button[aria-label*="发送"]',
      'button[aria-label*="Submit"]',
      'button.send-button',
    ];
    for (const sel of labelSelectors) {
      const el = document.querySelector(sel);
      if (el && isVisible(el) && !el.disabled && !el.closest('#gai-panel')) return el;
    }

    return null;
  }

  // 找上传/附件按钮
  function findUploadButton() {
    const selectors = [
      'button[aria-label*="Upload"]',
      'button[aria-label*="upload"]',
      'button[aria-label*="上传"]',
      'button[aria-label*="Attach"]',
      'button[aria-label*="附件"]',
      'button[aria-label*="Add image"]',
      'button[aria-label*="添加图片"]',
    ];
    for (const sel of selectors) {
      const el = document.querySelector(sel);
      if (el && isVisible(el) && !el.closest('#gai-panel')) return el;
    }
    return null;
  }

  // 统计页面上 AI 生成的图片数量
  // 关键区分：生成图 class="image loaded" 或 "image animate loaded"
  // 用户上传图 class="preview-image"
  function countGeneratedImages() {
    // 只匹配有 "image" 和 "loaded" class 的 img（AI 生成的）
    // 排除 "preview-image"（用户上传的）
    // 排除 "image-preview" 容器中的缩略图
    // 排除 "user-icon"（头像）
    const allImgs = document.querySelectorAll('img.image.loaded, img.image.animate');
    let count = 0;
    for (const img of allImgs) {
      // 确保不在我们面板中
      if (img.closest('#gai-panel')) continue;
      // 确保是实际的大图（>100px）
      if (img.width > 100 && img.height > 100) {
        count++;
      }
    }
    return count;
  }

  // 获取最新一张 AI 生成图片的 URL
  function getLatestGeneratedImage() {
    const allImgs = document.querySelectorAll('img.image.loaded, img.image.animate');
    const realImgs = Array.from(allImgs).filter(img => {
      if (img.closest('#gai-panel')) return false;
      return img.width > 100 && img.height > 100;
    });

    if (realImgs.length > 0) {
      const latestImg = realImgs[realImgs.length - 1];
      log(`找到生成图: ${latestImg.src.slice(0, 60)}...`, 'info');
      return latestImg.src;
    }
    return null;
  }

  // 等待元素出现
  function waitForElement(selector, timeout = 10000) {
    return new Promise((resolve, reject) => {
      const el = document.querySelector(selector);
      if (el) return resolve(el);

      const observer = new MutationObserver(() => {
        const el = document.querySelector(selector);
        if (el) {
          observer.disconnect();
          resolve(el);
        }
      });

      observer.observe(document.body, { childList: true, subtree: true });

      setTimeout(() => {
        observer.disconnect();
        reject(new Error('等待元素超时'));
      }, timeout);
    });
  }

  function isVisible(el) {
    const rect = el.getBoundingClientRect();
    return rect.width > 0 && rect.height > 0;
  }

  // ======================== 下载 ========================

  async function downloadImage(imgUrl, filename) {
    try {
      if (imgUrl.startsWith('blob:') || imgUrl.startsWith('data:')) {
        // blob/data URL：在 content script 中 fetch 然后创建下载链接
        const response = await fetch(imgUrl);
        const blob = await response.blob();
        const downloadUrl = URL.createObjectURL(blob);

        // 使用 <a> 标签直接下载（比 chrome.downloads 更可靠）
        const a = document.createElement('a');
        a.href = downloadUrl;
        a.download = filename;
        a.style.display = 'none';
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);

        setTimeout(() => URL.revokeObjectURL(downloadUrl), 5000);
        log(`已触发下载: ${filename}`, 'info');
      } else {
        // HTTPS URL - 先尝试 fetch 下载（可能因 CORS 失败）
        try {
          const response = await fetch(imgUrl, { mode: 'cors' });
          const blob = await response.blob();
          const downloadUrl = URL.createObjectURL(blob);

          const a = document.createElement('a');
          a.href = downloadUrl;
          a.download = filename;
          a.style.display = 'none';
          document.body.appendChild(a);
          a.click();
          document.body.removeChild(a);

          setTimeout(() => URL.revokeObjectURL(downloadUrl), 5000);
        } catch (corsErr) {
          // CORS 失败，用 canvas 方式
          log('CORS 限制，使用 canvas 方式下载...', 'warn');
          await downloadViaCanvas(imgUrl, filename);
        }
      }
    } catch (err) {
      // 最后兜底：通过 background script 的 chrome.downloads API
      log('尝试 background 下载方式...', 'warn');
      chrome.runtime.sendMessage({
        type: 'DOWNLOAD_IMAGE',
        url: imgUrl,
        filename: `gemini-auto/${filename}`
      });
    }
  }

  async function downloadViaCanvas(imgSrc, filename) {
    return new Promise((resolve, reject) => {
      const img = new Image();
      img.crossOrigin = 'anonymous';
      img.onload = () => {
        const canvas = document.createElement('canvas');
        canvas.width = img.naturalWidth;
        canvas.height = img.naturalHeight;
        const ctx = canvas.getContext('2d');
        ctx.drawImage(img, 0, 0);
        canvas.toBlob((blob) => {
          const url = URL.createObjectURL(blob);
          const a = document.createElement('a');
          a.href = url;
          a.download = filename;
          a.style.display = 'none';
          document.body.appendChild(a);
          a.click();
          document.body.removeChild(a);
          setTimeout(() => URL.revokeObjectURL(url), 5000);
          resolve();
        }, 'image/png');
      };
      img.onerror = () => {
        // canvas 也失败了，用 background 方式
        chrome.runtime.sendMessage({
          type: 'DOWNLOAD_IMAGE',
          url: imgSrc,
          filename: `gemini-auto/${filename}`
        });
        resolve();
      };
      img.src = imgSrc;
    });
  }

  // ======================== UI 辅助 ========================

  function toggleButtons(running) {
    document.getElementById('gai-btn-start').style.display = running ? 'none' : 'flex';
    document.getElementById('gai-btn-pause').style.display = running ? 'flex' : 'none';
    document.getElementById('gai-btn-stop').style.display = running ? 'flex' : 'none';
  }

  function showProgress(show) {
    document.getElementById('gai-progress-section').classList.toggle('active', show);
  }

  function updateProgress(current, total) {
    const pct = total > 0 ? Math.round((current / total) * 100) : 0;
    document.getElementById('gai-progress-bar').style.width = pct + '%';
    document.getElementById('gai-progress-text').textContent = `${current} / ${total} (${pct}%)`;
  }

  function log(message, type = 'info') {
    const logEl = document.getElementById('gai-log');
    if (!logEl) return;
    const time = new Date().toLocaleTimeString('zh-CN', { hour12: false });
    const entry = document.createElement('div');
    entry.className = `log-entry ${type}`;
    entry.textContent = `[${time}] ${message}`;
    logEl.appendChild(entry);
    logEl.scrollTop = logEl.scrollHeight;

    // 同时输出到 console 方便调试
    console.log(`[图生图助手] [${type}] ${message}`);
  }

  // ======================== 持久化设置 ========================

  function saveSettings() {
    const settings = {
      prompt: document.getElementById('gai-prompt').value,
      delay: document.getElementById('gai-delay').value,
      prefix: document.getElementById('gai-prefix').value,
      autoDownload: document.getElementById('gai-auto-download').checked,
    };
    chrome.runtime.sendMessage({ type: 'SAVE_SETTINGS', settings });
  }

  function loadSettings() {
    chrome.runtime.sendMessage({ type: 'LOAD_SETTINGS' }, (resp) => {
      if (resp && resp.settings) {
        const s = resp.settings;
        if (s.prompt) document.getElementById('gai-prompt').value = s.prompt;
        if (s.delay) document.getElementById('gai-delay').value = s.delay;
        if (s.prefix) document.getElementById('gai-prefix').value = s.prefix;
        if (s.autoDownload !== undefined) {
          document.getElementById('gai-auto-download').checked = s.autoDownload;
        }
      }
    });
  }

  // ======================== 工具 ========================
  function sleep(ms) {
    return new Promise(resolve => setTimeout(resolve, ms));
  }

  // ======================== 启动 ========================
  createPanel();

})();
