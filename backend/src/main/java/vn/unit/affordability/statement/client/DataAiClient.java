package vn.unit.affordability.statement.client;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.core.ParameterizedTypeReference;
import org.springframework.http.client.JdkClientHttpRequestFactory;
import org.springframework.stereotype.Component;
import org.springframework.web.client.RestClient;

import java.net.http.HttpClient;
import java.time.Duration;
import java.util.Collections;
import java.util.List;

@Component
public class DataAiClient {

    private final RestClient restClient;

    public DataAiClient(
            @Value("${services.data-ai.base-url:http://localhost:8001}") String baseUrl,
            @Value("${services.data-ai.internal-token:local-dev-internal-token-hkdn-2026-secret}") String internalToken,
            @Value("${services.data-ai.assertion-key-id:backend-2026-01}") String assertionKeyId,
            @Value("${services.data-ai.assertion-secret:local-dev-assertion-signing-key-hkdn-2026-32bytes}") String assertionSecret,
            @Value("${services.data-ai.assertion-issuer:spring-boot-backend}") String assertionIssuer,
            @Value("${services.data-ai.assertion-audience:data-ai}") String assertionAudience,
            @Value("${services.data-ai.connect-timeout-seconds:3}") int connectTimeoutSeconds,
            @Value("${services.data-ai.read-timeout-seconds:30}") int readTimeoutSeconds) {

        HttpClient httpClient = HttpClient.newBuilder()
                .connectTimeout(Duration.ofSeconds(connectTimeoutSeconds))
                .build();
        JdkClientHttpRequestFactory requestFactory = new JdkClientHttpRequestFactory(httpClient);
        requestFactory.setReadTimeout(Duration.ofSeconds(readTimeoutSeconds));

        this.restClient = RestClient.builder()
                .baseUrl(baseUrl)
                .requestFactory(requestFactory)
                .defaultHeader("X-Internal-Service-Token", internalToken)
                .requestInterceptor(new DataAiSignedAssertionInterceptor(
                        assertionKeyId, assertionSecret, assertionIssuer, assertionAudience))
                .build();
    }

    public List<DataAiTransactionItem> fetchCaseTransactions(
            String caseId,
            String actorId,
            String actorRoles,
            String bankId) {
        List<DataAiTransactionItem> result = restClient.get()
                .uri("/api/v1/cases/{caseId}/transactions", caseId)
                .header("X-Actor-Id", actorId)
                .header("X-Actor-Roles", actorRoles)
                .header("X-Bank-Id", bankId)
                .retrieve()
                .body(new ParameterizedTypeReference<List<DataAiTransactionItem>>() {
                });
        return result != null ? result : Collections.emptyList();
    }
}
