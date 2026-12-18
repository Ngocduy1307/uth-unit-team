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
public class PayrollDeductionResponse {

    private String id;
    private String dossierId;
    private String payrollRecordId;
    private Long dossierVersion;
    private String deductionType;
    private String description;
    private BigDecimal amount;
    private String payPeriod;
    private String idempotencyKey;
    private String createdBy;
    private OffsetDateTime createdAt;
}
