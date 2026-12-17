package vn.unit.affordability.financial.orchestration;

import com.fasterxml.jackson.core.JsonGenerator;
import com.fasterxml.jackson.databind.MapperFeature;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.SerializationFeature;
import com.fasterxml.jackson.databind.json.JsonMapper;
import org.springframework.stereotype.Component;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.util.HexFormat;
import java.util.Objects;

/**
 * Computes deterministic SHA-256 fingerprints over canonical UTF-8 JSON per KAN-89 v1.0 & Jira KAN-364:
 * - Object keys sorted alphabetically, array element order preserved, BigDecimal written as plain string.
 * - calculationRunId derived from SHA-256 of [inputHash, codeVersion].
 */
@Component
public class InputFingerprintService {

    private final ObjectMapper canonicalMapper;

    public InputFingerprintService() {
        this.canonicalMapper = JsonMapper.builder()
                .configure(MapperFeature.SORT_PROPERTIES_ALPHABETICALLY, true)
                .configure(SerializationFeature.ORDER_MAP_ENTRIES_BY_KEYS, true)
                .configure(SerializationFeature.WRITE_DATES_AS_TIMESTAMPS, false)
                .configure(JsonGenerator.Feature.WRITE_BIGDECIMAL_AS_PLAIN, true)
                .findAndAddModules()
                .build();
    }

    public String computeInputHash(Object payload) {
        Objects.requireNonNull(payload, "Payload for inputHash must not be null");
        try {
            byte[] canonicalBytes = canonicalMapper.writeValueAsBytes(payload);
            return sha256Hex(canonicalBytes);
        } catch (Exception ex) {
            throw new IllegalStateException("Failed to serialize canonical JSON for inputHash", ex);
        }
    }

    public String computeCalculationRunId(String inputHash, String codeVersion) {
        Objects.requireNonNull(inputHash, "inputHash must not be null");
        Objects.requireNonNull(codeVersion, "codeVersion must not be null");
        String combined = "[\"" + inputHash + "\",\"" + codeVersion + "\"]";
        return sha256Hex(combined.getBytes(StandardCharsets.UTF_8));
    }

    public boolean hasChanged(String previousInputHash, String currentInputHash) {
        return !Objects.equals(previousInputHash, currentInputHash);
    }

    private String sha256Hex(byte[] bytes) {
        try {
            MessageDigest digest = MessageDigest.getInstance("SHA-256");
            return HexFormat.of().formatHex(digest.digest(bytes));
        } catch (NoSuchAlgorithmException ex) {
            throw new IllegalStateException("SHA-256 algorithm not available", ex);
        }
    }
}
