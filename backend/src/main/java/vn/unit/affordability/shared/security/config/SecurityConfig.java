package vn.unit.affordability.shared.security.config;

import com.fasterxml.jackson.databind.ObjectMapper;
import jakarta.servlet.http.HttpServletResponse;
import lombok.RequiredArgsConstructor;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.http.HttpMethod;
import org.springframework.http.MediaType;
import org.springframework.security.authentication.AuthenticationManager;
import org.springframework.security.config.annotation.authentication.configuration.AuthenticationConfiguration;
import org.springframework.security.config.annotation.method.configuration.EnableMethodSecurity;
import org.springframework.security.config.annotation.web.builders.HttpSecurity;
import org.springframework.security.config.annotation.web.configuration.EnableWebSecurity;
import org.springframework.security.config.annotation.web.configurers.AbstractHttpConfigurer;
import org.springframework.security.config.http.SessionCreationPolicy;
import org.springframework.security.crypto.bcrypt.BCryptPasswordEncoder;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.security.web.SecurityFilterChain;
import org.springframework.security.web.authentication.UsernamePasswordAuthenticationFilter;
import org.springframework.web.cors.CorsConfiguration;
import org.springframework.web.cors.CorsConfigurationSource;
import org.springframework.web.cors.UrlBasedCorsConfigurationSource;
import vn.unit.affordability.shared.dto.ApiResponse;
import vn.unit.affordability.shared.security.filter.JwtAuthenticationFilter;

import java.util.List;

@Configuration
@EnableWebSecurity
@EnableMethodSecurity
@RequiredArgsConstructor
public class SecurityConfig {

    private final JwtAuthenticationFilter jwtAuthenticationFilter;
    private final ObjectMapper objectMapper;

    @Bean
    public SecurityFilterChain securityFilterChain(HttpSecurity http) throws Exception {
        http
                .csrf(AbstractHttpConfigurer::disable)
                .cors(cors -> cors.configurationSource(corsConfigurationSource()))
                .sessionManagement(session -> session.sessionCreationPolicy(SessionCreationPolicy.STATELESS))
                .exceptionHandling(exceptions -> exceptions
                        .authenticationEntryPoint((request, response, authException) -> {
                            response.setStatus(HttpServletResponse.SC_UNAUTHORIZED);
                            response.setContentType(MediaType.APPLICATION_JSON_VALUE);
                            objectMapper.writeValue(
                                    response.getOutputStream(),
                                    ApiResponse.error("UNAUTHORIZED", "Authentication required or token invalid")
                            );
                        })
                        .accessDeniedHandler((request, response, accessDeniedException) -> {
                            response.setStatus(HttpServletResponse.SC_FORBIDDEN);
                            response.setContentType(MediaType.APPLICATION_JSON_VALUE);
                            objectMapper.writeValue(
                                    response.getOutputStream(),
                                    ApiResponse.error("FORBIDDEN", "Access denied for your role")
                            );
                        })
                )
                .authorizeHttpRequests(auth -> auth
                        .requestMatchers(
                                "/api/auth/login",
                                "/api/auth/logout",
                                "/api/v1/auth/login",
                                "/api/v1/auth/logout",
                                "/api/v1/health",
                                "/api/v1/health/**",
                                "/swagger-ui/**",
                                "/swagger-ui.html",
                                "/v3/api-docs/**",
                                "/actuator/health",
                                "/actuator/health/**"
                        ).permitAll()
                        .requestMatchers(HttpMethod.OPTIONS, "/**").permitAll()
                        .requestMatchers(
                                "/api/auth/session",
                                "/api/auth/me",
                                "/api/v1/auth/session",
                                "/api/v1/auth/me"
                        ).authenticated()
                        .requestMatchers(HttpMethod.POST, "/api/v1/dossiers").hasAnyRole("MAKER", "ADMIN")
                        .requestMatchers(HttpMethod.POST, "/api/v1/dossiers/*/submit", "/api/v1/cases/*/submit-review").hasAnyRole("MAKER", "ADMIN")
                        .requestMatchers(HttpMethod.POST, "/api/v1/dossiers/*/approve", "/api/v1/dossiers/*/reject", "/api/v1/cases/*/checker-decision").hasAnyRole("CHECKER", "ADMIN")
                        .requestMatchers(HttpMethod.POST, "/api/v1/dossiers/*/reopen", "/api/v1/cases/*/reopen").hasAnyRole("MAKER", "CHECKER", "ADMIN")
                        .requestMatchers(HttpMethod.PATCH, "/api/v1/dossiers/*/status").hasAnyRole("MAKER", "CHECKER", "ADMIN")
                        .requestMatchers(HttpMethod.POST, "/api/v1/dossiers/*/evidences").hasAnyRole("MAKER", "ADMIN")
                        .requestMatchers(HttpMethod.POST, "/api/v1/dossiers/*/documents").hasAnyRole("MAKER", "ADMIN")
                        .requestMatchers(HttpMethod.DELETE, "/api/v1/dossiers/*/documents/*").hasAnyRole("MAKER", "ADMIN")
                        .requestMatchers(HttpMethod.POST, "/api/v1/evidences/*/ocr-results").hasAnyRole("MAKER", "ADMIN")
                        .requestMatchers(HttpMethod.PATCH, "/api/v1/statement-accounts/*/verify").hasAnyRole("MAKER", "ADMIN")
                        .requestMatchers(HttpMethod.POST, "/api/v1/dossiers/*/statements/normalize", "/api/v1/dossiers/*/transactions/normalize").hasAnyRole("MAKER", "ADMIN")
                        .requestMatchers(HttpMethod.PATCH, "/api/v1/transactions/*").hasAnyRole("MAKER", "ADMIN")
                        .requestMatchers(HttpMethod.PATCH, "/api/v1/transactions/*/adjust").hasAnyRole("MAKER", "ADMIN")
                        .requestMatchers(HttpMethod.POST, "/api/v1/obligations", "/api/v1/financial/evaluate").hasAnyRole("MAKER", "ADMIN")
                        .requestMatchers(HttpMethod.POST, "/api/v1/dossiers/*/calculations").hasAnyRole("MAKER", "ADMIN")
                        .requestMatchers(HttpMethod.POST, "/api/v1/dossiers/*/income/match").hasAnyRole("MAKER", "ADMIN")
                        .requestMatchers(HttpMethod.POST, "/api/v1/dossiers/*/payroll").hasAnyRole("MAKER", "ADMIN")
                        .requestMatchers(HttpMethod.POST,
                                "/api/v1/dossiers/*/expenses",
                                "/api/v1/dossiers/*/debts",
                                "/api/v1/dossiers/*/debts/*/repayment-schedules",
                                "/api/v1/dossiers/*/payroll-deductions").hasAnyRole("MAKER", "ADMIN")
                        .requestMatchers(HttpMethod.PUT,
                                "/api/v1/dossiers/*/expenses/*",
                                "/api/v1/dossiers/*/debts/*").hasAnyRole("MAKER", "ADMIN")
                        .requestMatchers(HttpMethod.DELETE,
                                "/api/v1/dossiers/*/expenses/*",
                                "/api/v1/dossiers/*/debts/*",
                                "/api/v1/dossiers/*/payroll-deductions/*").hasAnyRole("MAKER", "ADMIN")
                        .requestMatchers(HttpMethod.PATCH, "/api/v1/dossiers/*/income/sources/*/status").hasAnyRole("MAKER", "ADMIN")
                        .requestMatchers("/api/v1/admin/**").hasRole("ADMIN")
                        .requestMatchers(HttpMethod.GET, "/api/v1/cases/*/report", "/api/v1/dossiers/*/report").hasAnyRole("MAKER", "CHECKER", "ADMIN")
                        .requestMatchers(HttpMethod.GET, "/api/v1/**").hasAnyRole("MAKER", "CHECKER", "ADMIN")
                        .anyRequest().authenticated()
                )
                .addFilterBefore(jwtAuthenticationFilter, UsernamePasswordAuthenticationFilter.class);

        return http.build();
    }

    @Bean
    public CorsConfigurationSource corsConfigurationSource() {
        CorsConfiguration config = new CorsConfiguration();
        config.setAllowedOrigins(List.of(
                "http://localhost:5173",
                "http://localhost:3000",
                "http://localhost:5500",
                "http://127.0.0.1:5500"
        ));
        config.setAllowedMethods(List.of("GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"));
        config.setAllowedHeaders(List.of(
                "Authorization",
                "Content-Type",
                "Accept",
                "X-Requested-With",
                "X-Actor-Id",
                "X-Actor-Roles",
                "X-Bank-Id",
                "Idempotency-Key",
                "If-Match",
                "X-Shadow-Mode",
                "X-Shadow-Tenant-Id"
        ));
        config.setExposedHeaders(List.of(
                "Authorization",
                "Set-Cookie",
                "ETag",
                "Content-Disposition",
                "X-Report-SHA256",
                "X-Policy-Version",
                "X-Analysis-Version"
        ));
        config.setAllowCredentials(true);
        config.setMaxAge(3600L);

        UrlBasedCorsConfigurationSource source = new UrlBasedCorsConfigurationSource();
        source.registerCorsConfiguration("/**", config);
        return source;
    }

    @Bean
    public PasswordEncoder passwordEncoder() {
        return new BCryptPasswordEncoder();
    }

    @Bean
    public AuthenticationManager authenticationManager(AuthenticationConfiguration config) throws Exception {
        return config.getAuthenticationManager();
    }
}
