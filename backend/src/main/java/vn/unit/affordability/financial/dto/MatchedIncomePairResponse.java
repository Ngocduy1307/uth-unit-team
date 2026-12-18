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
public class MatchedIncomePairResponse {

    private String payrollRecordId;
    private String bankCreditId;
    private String payPeriod;
    private BigDecimal payrollAmount;
    private BigDecimal bankCreditAmount;
    private BigDecimal difference;
    private String matchStatus;
}
