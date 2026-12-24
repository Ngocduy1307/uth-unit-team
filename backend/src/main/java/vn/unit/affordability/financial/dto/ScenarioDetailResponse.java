package vn.unit.affordability.financial.dto;

import com.fasterxml.jackson.annotation.JsonInclude;
import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Getter;
import lombok.NoArgsConstructor;
import lombok.Setter;

import java.math.BigDecimal;

@Getter
@Setter
@NoArgsConstructor
@AllArgsConstructor
@Builder
@JsonInclude(JsonInclude.Include.NON_NULL)
public class ScenarioDetailResponse {

    private String id;
    private String scenarioType;
    private BigDecimal adjustedIncome;
    private BigDecimal effectiveExpense;
    private BigDecimal existingDebtService;
    private BigDecimal proposedLoanPayment;
    private BigDecimal totalDebtService;
    private BigDecimal residualRt;
    private BigDecimal dtiQt;
    private String policyStatus;
}
