package vn.unit.affordability.financial.dto;

import com.fasterxml.jackson.annotation.JsonInclude;
import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Getter;
import lombok.NoArgsConstructor;
import lombok.Setter;

import java.math.BigDecimal;
import java.time.OffsetDateTime;

@Getter
@Setter
@NoArgsConstructor
@AllArgsConstructor
@Builder
@JsonInclude(JsonInclude.Include.NON_NULL)
public class ExpenseResponse {

    private String id;
    private String dossierId;
    private Long dossierVersion;
    private String category;
    private String description;
    private BigDecimal amount;
    private String frequency;
    private BigDecimal monthlyEquivalent;
    private String source;
    private Boolean isRecurring;
    private String idempotencyKey;
    private String createdBy;
    private OffsetDateTime createdAt;
    private OffsetDateTime updatedAt;
}
