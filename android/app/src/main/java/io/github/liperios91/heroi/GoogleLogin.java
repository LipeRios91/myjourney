package io.github.liperios91.heroi;

import android.app.Activity;
import android.os.CancellationSignal;

import androidx.credentials.ClearCredentialStateRequest;
import androidx.credentials.Credential;
import androidx.credentials.CredentialManager;
import androidx.credentials.CredentialManagerCallback;
import androidx.credentials.CustomCredential;
import androidx.credentials.GetCredentialRequest;
import androidx.credentials.GetCredentialResponse;
import androidx.credentials.exceptions.ClearCredentialException;
import androidx.credentials.exceptions.GetCredentialCancellationException;
import androidx.credentials.exceptions.GetCredentialException;
import androidx.credentials.exceptions.NoCredentialException;

import com.google.android.libraries.identity.googleid.GetSignInWithGoogleOption;
import com.google.android.libraries.identity.googleid.GoogleIdTokenCredential;

/**
 * Login do próprio Android. O Google proíbe entrar com a conta dentro de um
 * navegador embutido, e com razão: assim a senha nunca passa por este app. Ele
 * só recebe um comprovante de curta duração, que o Firebase confere.
 */
final class GoogleLogin {
    interface Result { void done(String idToken, String error); }

    private GoogleLogin() { }

    static void start(Activity a, String clientId, Result result) {
        if (clientId == null || !clientId.matches("\\d{6,20}-[a-z0-9]{10,60}\\.apps\\.googleusercontent\\.com")) { result.done(null, "config"); return; }
        GetCredentialRequest request = new GetCredentialRequest.Builder()
                .addCredentialOption(new GetSignInWithGoogleOption.Builder(clientId).build()).build();
        CredentialManager.create(a).getCredentialAsync(a, request, new CancellationSignal(), a.getMainExecutor(),
                new CredentialManagerCallback<GetCredentialResponse, GetCredentialException>() {
                    @Override public void onResult(GetCredentialResponse r) {
                        Credential c = r.getCredential();
                        try {
                            if (c instanceof CustomCredential && GoogleIdTokenCredential.TYPE_GOOGLE_ID_TOKEN_CREDENTIAL.equals(c.getType())) {
                                result.done(GoogleIdTokenCredential.createFrom(c.getData()).getIdToken(), null);
                                return;
                            }
                        } catch (RuntimeException e) { /* resposta que não é do Google */ }
                        result.done(null, "resposta");
                    }
                    @Override public void onError(GetCredentialException e) { result.done(null, reason(e)); }
                });
    }

    /** Nome curto do problema; quem escreve a frase é o app web. */
    private static String reason(GetCredentialException e) {
        String m = String.valueOf(e.getMessage());
        if (m.contains("28444") || m.contains("Developer console") || m.contains("[10]")) return "registro"; // falta cadastrar o app no Firebase
        if (m.contains("[16]")) return "registro-ou-cancelado"; // o Google usa o mesmo código pros dois
        if (e instanceof GetCredentialCancellationException) return "cancelado";
        if (m.contains("[7]")) return "rede";
        if (e instanceof NoCredentialException) return "sem-conta";
        return "falha";
    }

    /** Ao sair da conta: o próximo login pergunta de novo qual usar. */
    static void forget(Activity a) {
        CredentialManager.create(a).clearCredentialStateAsync(new ClearCredentialStateRequest(), new CancellationSignal(), a.getMainExecutor(),
                new CredentialManagerCallback<Void, ClearCredentialException>() {
                    @Override public void onResult(Void v) { }
                    @Override public void onError(ClearCredentialException e) { }
                });
    }
}
