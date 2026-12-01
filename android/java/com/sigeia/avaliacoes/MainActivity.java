package com.sigeia.avaliacoes;

import android.Manifest;
import android.app.Activity;
import android.content.ContentValues;
import android.content.Intent;
import android.content.pm.ActivityInfo;
import android.content.pm.PackageManager;
import android.graphics.Insets;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Environment;
import android.print.PrintAttributes;
import android.print.PrintDocumentAdapter;
import android.print.PrintManager;
import android.provider.MediaStore;
import android.util.Base64;
import android.view.View;
import android.view.ViewGroup;
import android.view.ViewTreeObserver;
import android.view.WindowInsets;
import android.webkit.DownloadListener;
import android.webkit.JavascriptInterface;
import android.webkit.PermissionRequest;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;
import android.widget.Toast;

import java.io.ByteArrayInputStream;
import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.util.HashMap;
import java.util.Map;

/**
 * SICEP+ — casca nativa.
 *
 * O app web é carregado dos assets do próprio APK por uma origem https local
 * (appassets.androidplatform.net), exatamente como no servidor: mesmas URLs,
 * mesmo service worker, mesmo IndexedDB. Nenhum arquivo do app é alterado.
 *
 * Pontes necessárias para o WebView se comportar como o navegador:
 *  - permissão de câmera para o getUserMedia da leitura de cartões;
 *  - seletor de arquivos do <input type="file"> ("Enviar foto");
 *  - download de Blob (exportar cartão em PDF/PNG) para a pasta Downloads;
 *  - window.print() ligado ao serviço de impressão do Android.
 */
public class MainActivity extends Activity {

    private static final String HOST = "appassets.androidplatform.net";
    private static final String ORIGIN = "https://" + HOST;

    private static final int REQ_ARQUIVO = 1001;
    private static final int REQ_CAMERA = 1002;
    private static final int REQ_STORAGE = 1003;

    private WebView web;
    private ValueCallback<Uri[]> arquivoCallback;
    private PermissionRequest cameraPendente;

    private String salvarNome;
    private byte[] salvarBytes;

    @Override
    protected void onCreate(Bundle estado) {
        super.onCreate(estado);

        web = new WebView(this);
        web.setLayoutParams(new ViewGroup.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
        web.setBackgroundColor(0xFFF7F8FA);

        WebSettings cfg = web.getSettings();
        cfg.setJavaScriptEnabled(true);
        cfg.setDomStorageEnabled(true);
        cfg.setDatabaseEnabled(true);
        cfg.setMediaPlaybackRequiresUserGesture(false);
        cfg.setAllowFileAccess(false);
        cfg.setAllowContentAccess(false);
        cfg.setSupportZoom(false);
        cfg.setBuiltInZoomControls(false);
        cfg.setDisplayZoomControls(false);
        cfg.setUseWideViewPort(false);
        cfg.setLoadWithOverviewMode(false);
        // LOAD_NO_CACHE: todo o conteúdo vem do próprio APK (interceptado em
        // shouldInterceptRequest), então cada abertura lê os arquivos da versão
        // instalada. Sem isso o aparelho podia continuar rodando o JS/CSS antigo
        // depois de instalar uma versão nova por cima.
        cfg.setCacheMode(WebSettings.LOAD_NO_CACHE);

        web.setWebViewClient(new ClienteWeb());
        web.setWebChromeClient(new ClienteChrome());
        web.addJavascriptInterface(new Ponte(), "SicepApk");

        web.setDownloadListener(new DownloadListener() {
            @Override
            public void onDownloadStart(String url, String agente, String disposicao, String tipo, long tamanho) {
                // Blob é tratado pelo script injetado (o WebView não baixa blob:).
                if (url == null || url.startsWith("blob:")) return;
                if (url.startsWith("http://") || url.startsWith("https://")) {
                    try {
                        startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse(url)));
                    } catch (Exception e) {
                        avisar("Não foi possível abrir o download.");
                    }
                }
            }
        });

        // O container recebe a barra de status como espaçamento, então o app
        // começa abaixo dela mesmo quando o sistema desenha a janela por
        // baixo da barra (edge-to-edge).
        final FrameLayout raiz = new FrameLayout(this);
        raiz.setBackgroundColor(0xFFF7F8FA);
        raiz.addView(web, new FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.MATCH_PARENT, FrameLayout.LayoutParams.MATCH_PARENT));

        setContentView(raiz);
        ajustarBarrasDoSistema(raiz);
        web.loadUrl(ORIGIN + "/index.html");
    }

    /**
     * Reserva o espaço que a barra de status cobre no topo.
     *
     * Em vez de confiar no padding vindo dos insets (que em alguns aparelhos
     * chega zerado ou tarde demais), mede quanto a janela realmente está por
     * baixo da barra: se a raiz começa em y=0 e a barra tem 72px, o conteúdo
     * desce 72px; se a janela já começa abaixo da barra, nada é adicionado.
     */
    private void ajustarBarrasDoSistema(final FrameLayout raiz) {
        raiz.getViewTreeObserver().addOnGlobalLayoutListener(new ViewTreeObserver.OnGlobalLayoutListener() {
            @Override
            public void onGlobalLayout() {
                aplicarTopo(raiz);
            }
        });

        if (Build.VERSION.SDK_INT >= 30) {
            raiz.setOnApplyWindowInsetsListener(new View.OnApplyWindowInsetsListener() {
                @Override
                public WindowInsets onApplyWindowInsets(View v, WindowInsets insets) {
                    aplicarTopo(v);
                    return WindowInsets.CONSUMED;
                }
            });
        } else {
            raiz.setOnApplyWindowInsetsListener(new View.OnApplyWindowInsetsListener() {
                @Override
                @SuppressWarnings("deprecation")
                public WindowInsets onApplyWindowInsets(View v, WindowInsets insets) {
                    aplicarTopo(v);
                    return insets;
                }
            });
        }

        raiz.post(new Runnable() {
            @Override
            public void run() {
                aplicarTopo(raiz);
            }
        });
    }

    private void aplicarTopo(View v) {
        int cobertura = coberturaDaBarra(v);
        if (v.getPaddingTop() == cobertura) return;
        v.setPadding(v.getPaddingLeft(), cobertura, v.getPaddingRight(), v.getPaddingBottom());
    }

    /** Quantos pixels da raiz ficam escondidos atrás da barra de status. */
    private int coberturaDaBarra(View v) {
        int barra = alturaDaBarraDeStatus();
        int pelaJanela = alturaDoInsetSuperior(v);
        if (pelaJanela > barra) barra = pelaJanela;

        int[] posicao = new int[2];
        v.getLocationOnScreen(posicao);
        int coberto = barra - posicao[1];
        return coberto > 0 ? coberto : 0;
    }

    private int alturaDaBarraDeStatus() {
        int id = getResources().getIdentifier("status_bar_height", "dimen", "android");
        return id > 0 ? getResources().getDimensionPixelSize(id) : 0;
    }

    private int alturaDoInsetSuperior(View v) {
        WindowInsets insets = v.getRootWindowInsets();
        if (insets == null) return 0;
        if (Build.VERSION.SDK_INT >= 30) {
            Insets barras = insets.getInsets(WindowInsets.Type.statusBars() | WindowInsets.Type.displayCutout());
            return barras.top;
        }
        return insets.getSystemWindowInsetTop();
    }

    /* ---------------------------------------------------------------- web */

    private class ClienteWeb extends WebViewClient {

        @Override
        public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest req) {
            Uri uri = req.getUrl();
            if (uri == null || !HOST.equals(uri.getHost())) return null;
            String caminho = uri.getPath();
            if (caminho == null || caminho.isEmpty() || "/".equals(caminho)) caminho = "/index.html";
            if (caminho.endsWith("/")) caminho = caminho + "index.html";
            if (caminho.startsWith("/")) caminho = caminho.substring(1);

            try {
                InputStream entrada = getAssets().open("www/" + caminho);
                // no-store: nada do app fica no cache HTTP do WebView — inclusive o
                // sw.js, que é o que faz a versão nova do service worker ser percebida.
                Map<String, String> cabecalhos = new HashMap<>();
                cabecalhos.put("Cache-Control", "no-store, must-revalidate");
                cabecalhos.put("Pragma", "no-cache");
                return new WebResourceResponse(tipoDe(caminho), "UTF-8", 200, "OK", cabecalhos, entrada);
            } catch (Exception e) {
                return new WebResourceResponse("text/plain", "UTF-8", 404, "Not Found", null,
                        new ByteArrayInputStream("404".getBytes()));
            }
        }

        @Override
        public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest req) {
            Uri uri = req.getUrl();
            if (uri == null) return true;
            if (HOST.equals(uri.getHost())) return false;
            String esquema = uri.getScheme() == null ? "" : uri.getScheme();
            if (esquema.equals("http") || esquema.equals("https")) {
                try {
                    startActivity(new Intent(Intent.ACTION_VIEW, uri));
                } catch (Exception e) {
                    avisar("Não foi possível abrir o link.");
                }
                return true;
            }
            return true;
        }

        @Override
        public void onPageFinished(WebView view, String url) {
            if (url == null || !url.startsWith(ORIGIN)) return;
            injetarPontes(view);
        }
    }

    private class ClienteChrome extends WebChromeClient {

        @Override
        public void onPermissionRequest(final PermissionRequest pedido) {
            runOnUiThread(new Runnable() {
                @Override
                public void run() {
                    if (!temCameraNoPedido(pedido)) {
                        pedido.deny();
                        return;
                    }
                    if (checkSelfPermission(Manifest.permission.CAMERA) != PackageManager.PERMISSION_GRANTED) {
                        cameraPendente = pedido;
                        requestPermissions(new String[]{Manifest.permission.CAMERA}, REQ_CAMERA);
                        return;
                    }
                    pedido.grant(new String[]{PermissionRequest.RESOURCE_VIDEO_CAPTURE});
                }
            });
        }

        @Override
        public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> callback, FileChooserParams params) {
            if (arquivoCallback != null) {
                arquivoCallback.onReceiveValue(null);
            }
            arquivoCallback = callback;
            try {
                Intent escolher = new Intent(Intent.ACTION_GET_CONTENT);
                escolher.addCategory(Intent.CATEGORY_OPENABLE);
                escolher.setType("image/*");
                startActivityForResult(Intent.createChooser(escolher, "Escolher imagem"), REQ_ARQUIVO);
                return true;
            } catch (Exception e) {
                arquivoCallback = null;
                return false;
            }
        }
    }

    private static boolean temCameraNoPedido(PermissionRequest pedido) {
        for (String recurso : pedido.getResources()) {
            if (PermissionRequest.RESOURCE_VIDEO_CAPTURE.equals(recurso)) return true;
        }
        return false;
    }

    /* ------------------------------------------------------- pontes (JS) */

    private class Ponte {

        /** Blob exportado pelo app (PDF/PNG do cartão) -> pasta Downloads/SICEP+. */
        @JavascriptInterface
        public void receberArquivo(final String nome, final String base64) {
            if (base64 == null || base64.isEmpty()) return;
            final String nomeLimpo = limparNome(nome);
            final byte[] dados;
            try {
                dados = Base64.decode(base64, Base64.DEFAULT);
            } catch (Exception e) {
                return;
            }
            runOnUiThread(new Runnable() {
                @Override
                public void run() {
                    salvar(nomeLimpo, dados);
                }
            });
        }

        /** Links externos (target="_blank", ex.: sistema acadêmico) abrem no navegador. */
        @JavascriptInterface
        public void abrirLink(final String url) {
            if (url == null || url.isEmpty()) return;
            runOnUiThread(new Runnable() {
                @Override
                public void run() {
                    try {
                        startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse(url)));
                    } catch (Exception e) {
                        avisar("Não foi possível abrir o link.");
                    }
                }
            });
        }

        /** window.print() do app (imprimir cartões). */
        @JavascriptInterface
        public void imprimir() {
            runOnUiThread(new Runnable() {
                @Override
                public void run() {
                    try {
                        PrintManager gerenciador = (PrintManager) getSystemService(PRINT_SERVICE);
                        if (gerenciador == null) {
                            avisar("Impressão não disponível neste aparelho.");
                            return;
                        }
                        PrintDocumentAdapter adaptador = web.createPrintDocumentAdapter("SICEP+ cartão");
                        gerenciador.print("SICEP+ cartão", adaptador, new PrintAttributes.Builder().build());
                    } catch (Exception e) {
                        avisar("Impressão não disponível neste aparelho.");
                    }
                }
            });
        }

        /** Deita a tela da leitura (horizontal) ou volta para em pé — botão ao lado da lanterna. */
        @JavascriptInterface
        public void orientacao(final String modo) {
            runOnUiThread(new Runnable() {
                @Override
                public void run() {
                    if ("deitado".equals(modo)) {
                        setRequestedOrientation(ActivityInfo.SCREEN_ORIENTATION_SENSOR_LANDSCAPE);
                    } else {
                        setRequestedOrientation(ActivityInfo.SCREEN_ORIENTATION_PORTRAIT);
                    }
                }
            });
        }
    }

    private void injetarPontes(WebView view) {
        String js =
                "(function(){"
              + "if(window.__sicepPontes)return;window.__sicepPontes=true;"
              // window.print() -> impressão do Android
              + "window.print=function(){try{SicepApk.imprimir();}catch(e){}};"
              // download de Blob (a[download] apontando para blob:) -> Downloads
              + "document.addEventListener('click',function(ev){"
              +   "var a=ev.target&&ev.target.closest?ev.target.closest('a[download]'):null;"
              +   "if(!a)return;"
              +   "var href=a.getAttribute('href')||'';"
              +   "if(href.indexOf('blob:')!==0)return;"
              +   "ev.preventDefault();"
              +   "var nome=a.getAttribute('download')||'sicep';"
              +   "fetch(href).then(function(r){return r.blob();}).then(function(b){"
              +     "var fr=new FileReader();"
              +     "fr.onload=function(){var d=String(fr.result);var i=d.indexOf(',');"
              +       "try{SicepApk.receberArquivo(nome,d.slice(i+1));}catch(e){}};"
              +     "fr.readAsDataURL(b);"
              +   "}).catch(function(){});"
              + "},true);"
              // links target="_blank" -> navegador do sistema
              + "document.addEventListener('click',function(ev){"
              +   "var a=ev.target&&ev.target.closest?ev.target.closest('a[target=_blank]'):null;"
              +   "if(!a)return;var href=a.href||'';if(!href)return;"
              +   "ev.preventDefault();"
              +   "try{SicepApk.abrirLink(href);}catch(e){}"
              + "},true);"
              + "})();";
        view.evaluateJavascript(js, null);
    }

    /* ---------------------------------------------------------- arquivos */

    private void salvar(String nome, byte[] dados) {
        try {
            Uri destino;
            if (Build.VERSION.SDK_INT >= 29) {
                ContentValues valores = new ContentValues();
                valores.put(MediaStore.MediaColumns.DISPLAY_NAME, nome);
                valores.put(MediaStore.MediaColumns.MIME_TYPE, tipoDe(nome));
                valores.put(MediaStore.MediaColumns.RELATIVE_PATH, Environment.DIRECTORY_DOWNLOADS + "/SICEP+");
                destino = getContentResolver().insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, valores);
                if (destino == null) throw new Exception("destino indisponível");
                OutputStream saida = getContentResolver().openOutputStream(destino);
                try {
                    saida.write(dados);
                } finally {
                    saida.close();
                }
            } else {
                if (checkSelfPermission(Manifest.permission.WRITE_EXTERNAL_STORAGE) != PackageManager.PERMISSION_GRANTED) {
                    salvarNome = nome;
                    salvarBytes = dados;
                    requestPermissions(new String[]{Manifest.permission.WRITE_EXTERNAL_STORAGE}, REQ_STORAGE);
                    return;
                }
                File pasta = new File(Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_DOWNLOADS), "SICEP+");
                if (!pasta.exists()) pasta.mkdirs();
                File arquivo = new File(pasta, nome);
                FileOutputStream saida = new FileOutputStream(arquivo);
                try {
                    saida.write(dados);
                } finally {
                    saida.close();
                }
            }
            avisar("Salvo em Downloads/SICEP+: " + nome);
        } catch (Exception e) {
            avisar("Não foi possível salvar o arquivo: " + e.getMessage());
        }
    }

    private static String limparNome(String nome) {
        String base = (nome == null ? "" : nome).trim();
        base = base.replaceAll("[\\\\/:*?\"<>|]+", "-").replaceAll("[^\\p{L}\\p{N}._\\- ]+", "-");
        base = base.replaceAll("\\s+", " ").trim();
        if (base.isEmpty()) base = "sicep";
        if (base.length() > 120) base = base.substring(0, 120);
        return base;
    }

    private static String tipoDe(String caminho) {
        String p = caminho.toLowerCase();
        if (p.endsWith(".html") || p.endsWith(".htm")) return "text/html";
        if (p.endsWith(".js") || p.endsWith(".mjs")) return "text/javascript";
        if (p.endsWith(".css")) return "text/css";
        if (p.endsWith(".json")) return "application/json";
        if (p.endsWith(".webmanifest")) return "application/manifest+json";
        if (p.endsWith(".svg")) return "image/svg+xml";
        if (p.endsWith(".png")) return "image/png";
        if (p.endsWith(".jpg") || p.endsWith(".jpeg")) return "image/jpeg";
        if (p.endsWith(".webp")) return "image/webp";
        if (p.endsWith(".ico")) return "image/x-icon";
        if (p.endsWith(".woff2")) return "font/woff2";
        if (p.endsWith(".woff")) return "font/woff";
        if (p.endsWith(".wasm")) return "application/wasm";
        if (p.endsWith(".pdf")) return "application/pdf";
        if (p.endsWith(".txt")) return "text/plain";
        return "application/octet-stream";
    }

    /* ------------------------------------------------------------ ciclo */

    @Override
    protected void onActivityResult(int codigo, int resultado, Intent dados) {
        if (codigo == REQ_ARQUIVO) {
            Uri[] uris = null;
            if (resultado == RESULT_OK && dados != null && dados.getData() != null) {
                uris = new Uri[]{dados.getData()};
            }
            if (arquivoCallback != null) {
                arquivoCallback.onReceiveValue(uris);
                arquivoCallback = null;
            }
            return;
        }
        super.onActivityResult(codigo, resultado, dados);
    }

    @Override
    public void onRequestPermissionsResult(int codigo, String[] permissoes, int[] resultados) {
        if (codigo == REQ_CAMERA) {
            if (cameraPendente != null) {
                boolean concedido = resultados.length > 0 && resultados[0] == PackageManager.PERMISSION_GRANTED;
                if (concedido) cameraPendente.grant(new String[]{PermissionRequest.RESOURCE_VIDEO_CAPTURE});
                else cameraPendente.deny();
                cameraPendente = null;
            }
            return;
        }
        if (codigo == REQ_STORAGE) {
            boolean concedido = resultados.length > 0 && resultados[0] == PackageManager.PERMISSION_GRANTED;
            if (concedido && salvarBytes != null) {
                String nome = salvarNome;
                byte[] dados = salvarBytes;
                salvarNome = null;
                salvarBytes = null;
                salvar(nome, dados);
            } else {
                salvarNome = null;
                salvarBytes = null;
                avisar("Permissão de armazenamento necessária para salvar o arquivo.");
            }
            return;
        }
        super.onRequestPermissionsResult(codigo, permissoes, resultados);
    }

    @Override
    public void onBackPressed() {
        if (web != null && web.canGoBack()) web.goBack();
        else super.onBackPressed();
    }

    @Override
    protected void onPause() {
        if (web != null) web.onPause();
        super.onPause();
    }

    @Override
    protected void onResume() {
        super.onResume();
        if (web != null) web.onResume();
    }

    @Override
    protected void onDestroy() {
        if (web != null) {
            web.setVisibility(View.GONE);
            web.destroy();
            web = null;
        }
        super.onDestroy();
    }

    private void avisar(String texto) {
        Toast.makeText(this, texto, Toast.LENGTH_LONG).show();
    }
}
