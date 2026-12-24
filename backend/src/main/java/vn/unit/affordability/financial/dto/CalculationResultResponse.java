package vn.unit.affordability.financial.dto;

import com.fasterxml.jackson.annotation.JsonInclude;
import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Getter;
import lombok.NoArgsConstructor;
import lombok.Setter;

import java.math.BigDecimal;
import java.time.OffsetDateTime;
import java.util.List;

@Getter
@Setter
@NoArgsConstructor
@AllArgsConstructor
@Builder
@JsonInclude(JsonInclude.Include.NON_NULL)
public class CalculationResultResponse {

    private String id;
    private String dossierId;
    private Integer analysisVersion;
    private String policyVersionId;
    private String policyVersionCode;
    private Long dossierVersion;
    private String status;
    private boolean stale;
    private String policyOutcome;
    private BigDecimal eligibleNetIncome;
    private BigDecimal declaredLivingExpenses;
    private BigDecimal floorLivingExpenses;
    private BigDecimal effectiveLivingExpenses;
    private BigDecimal existingDebtService;
    private BigDecimal proposedLoanAmount;
    private Integer proposedLoanTenorMonths;
    private BigDecimal proposedInterestRate;
    private BigDecimal proposedLoanPayment;
    private String failureReason;
    private String createdBy;
    private OffsetDateTime createdAt;
    private List<ScenarioDetailResponse> scenarios;
}
