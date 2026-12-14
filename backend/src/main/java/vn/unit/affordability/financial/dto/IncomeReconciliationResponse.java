package vn.unit.affordability.financial.dto;

import com.fasterxml.jackson.annotation.JsonInclude;
import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Getter;
import lombok.NoArgsConstructor;
import lombok.Setter;
import vn.unit.affordability.statement.dto.TransactionRecordResponse;

import java.math.BigDecimal;
import java.util.List;

@Getter
@Setter
@NoArgsConstructor
@AllArgsConstructor
@Builder
@JsonInclude(JsonInclude.Include.NON_NULL)
public class IncomeReconciliationResponse {

    private String dossierId;
    private BigDecimal declaredMonthlyIncome;
    private int payrollCount;
    private BigDecimal totalPayrollNetAmount;
    private BigDecimal averageMonthlyPayroll;
    private int bankCreditsCount;
    private BigDecimal totalBankCreditsAmount;
    private BigDecimal averageMonthlyBankCredits;
    private boolean matchingReady;
    private List<PayrollRecordResponse> payrollRecords;
    private List<TransactionRecordResponse> bankCredits;
}
