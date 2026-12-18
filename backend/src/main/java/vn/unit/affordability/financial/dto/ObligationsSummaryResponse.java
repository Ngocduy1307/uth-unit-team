package vn.unit.affordability.financial.dto;

import com.fasterxml.jackson.annotation.JsonInclude;
import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Getter;
import lombok.NoArgsConstructor;
import lombok.Setter;

import java.math.BigDecimal;
import java.util.List;

@Getter
@Setter
@NoArgsConstructor
@AllArgsConstructor
@Builder
@JsonInclude(JsonInclude.Include.NON_NULL)
public class ObligationsSummaryResponse {

    private String dossierId;
    private Long dossierVersion;
    private BigDecimal totalMonthlyExpenses;
    private BigDecimal totalMonthlyDebtPayments;
    private BigDecimal totalPayrollDeductions;
    private BigDecimal totalMonthlyObligations;
    private List<ExpenseResponse> expenses;
    private List<DebtRecordResponse> debts;
    private List<PayrollDeductionResponse> payrollDeductions;
    private List<RepaymentScheduleResponse> repaymentSchedules;
}
