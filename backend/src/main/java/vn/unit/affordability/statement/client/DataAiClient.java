package vn.unit.affordability.statement.client;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.core.ParameterizedTypeReference;
import org.springframework.http.HttpStatus;
import org.springframework.http.client.JdkClientHttpRequestFactory;
import org.springframework.stereotype.Component;
import org.springframework.web.client.ResourceAccessException;
import org.springframework.web.client.RestClient;
import org.springframework.web.client.RestClientResponseException;
import vn.unit.affordability.shared.exception.BusinessValidationException;
import vn.unit.affordability.shared.exception.ExternalServiceUnavailableException;
import vn.unit.affordability.shared.exception.ResourceNotFoundException;

import java.net.http.HttpClient;
import java.time.Duration;
import java.util.Collections;
import java.util.List;

@Component
public class DataAiClient {

    private static final ObjectMapper OBJECT_MAPPER = new ObjectMapper();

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
        try {
            List<DataAiTransactionItem> result = restClient.get()
                    .uri("/api/v1/cases/{caseId}/transactions", caseId)
                    .header("X-Actor-Id", actorId)
                    .header("X-Actor-Roles", actorRoles)
                    .header("X-Bank-Id", bankId)
                    .retrieve()
                    .body(new ParameterizedTypeReference<List<DataAiTransactionItem>>() {
                    });
            return result != null ? result : Collections.emptyList();
        } catch (RestClientResponseException ex) {
            if (ex.getStatusCode().value() == HttpStatus.NOT_FOUND.value()) {
                throw new ResourceNotFoundException(
                        "DATA_AI case not found for externalCaseId '" + caseId + "' (bankId='" + bankId
                                + "'). Verify the External Case ID or run demo seed on DATA_AI.");
            }
            String detail = extractDetailMessage(ex.getResponseBodyAsString());
            throw new BusinessValidationException(
                    "DATA_AI returned HTTP " + ex.getStatusCode().value()
                            + (detail.isBlank() ? "" : ": " + detail));
        } catch (ResourceAccessException ex) {
            throw new ExternalServiceUnavailableException(
                    "DATA_AI service is unavailable or timed out. Ensure DATA_AI is running on port 8001.", ex);
        }
    }

    private String extractDetailMessage(String body) {
        if (body == null || body.isBlank()) {
            return "";
        }
        try {
            JsonNode root = OBJECT_MAPPER.readTree(body);
            if (root.hasNonNull("detail")) {
                return root.get("detail").asText();
            }
            if (root.hasNonNull("message")) {
                return root.get("message").asText();
            }
        } catch (Exception ignored) {
        }
        return body.length() > 200 ? body.substring(0, 200) : body;
    }
}
