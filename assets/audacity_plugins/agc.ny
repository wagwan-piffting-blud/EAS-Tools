;nyquist plug-in
;version 3
;type process
;name "Automatic Gain Control..."
;action "Applying AGC..."
;info "by Steve Daulton (www.easyspacepro.com).\nReleased under GPL v2.\n"

;; agc.ny by Steve Daulton. Sept 2012.
;; Released under terms of the GNU General Public License version 2:
;; http://www.gnu.org/licenses/old-licenses/gpl-2.0.html

;; Attenuate noise floor can act as a "noise squelch"

;control mix "AGC strength" int "%" 100 0 100
;control speed "Gain reaction speed" real "seconds" 1.5 0.5 10
;control prefilter "Audio source filter" choice "Music,Voice,Telephone" 0  
;control floor "Squelch threshold level" int "dB" -60 -60 -6
;control gate "Squelch attenuation" real "dB" 0 -30 0


(setq mix (min 1 (max 0 (/ mix 100.0))))
(setq speed (/ speed 2.0))
(setq gate (/ (db-to-linear (- gate floor)) 2.0))
(setq floor (db-to-linear (max -120 floor)))

(setq finish (get-duration 1))

(setf s 
  (case prefilter
    (1 (lowpass2 (highpass4 s 150) 7000))
    (2 (lowpass4 (highpass4 s 300) 5000))
    (T s)))
    
;;; raised cosine window function
(defun window (sig gain dur)
  (let ((pitch (hz-to-step (/ 0.5 dur))))
    (abs-env
      (mult 0.5 sig gain 
        (sum 1 
          (osc pitch (* dur 2) *table* -90))))))

;;; half cycle raised cosine window
(defun half-win (sig gain dur)
  (let ((pitch (hz-to-step (/ 0.5 dur))))
    (abs-env 
      (mult 0.5 sig gain 
        (sum 1 (osc pitch dur *table* 90))))))

;;; Calculate gain
(defun peak-gain (sig dur end-flag)
  (when (arrayp sig)
    (setf sig 
      (s-max (snd-abs (aref sig 0))
        (snd-abs (aref sig 1)))))
  (let* ((samples (truncate (* dur *sound-srate*)))
         (temporal (peak sig samples)))
    (cond
      ((< temporal floor) gate)
      ((= end-flag 1)(min (/ 0.9 temporal) 0.5))
      (T (/ 0.9 temporal)))))

;;; AGC
(defun agc (sig step duration)
  ;; initialise output
  (setf output 
    (let ((gain (peak-gain s (* step 2) 0)))
      (half-win s gain step)))
  (do* ((start 0 (+ start step))
        (dur (* 2 step))
        (end (+ dur step) (+ start dur)))
       ((>= start duration) output)
    (setf snip (multichan-expand #'extract-abs start end s))
    (setq gain
      (if (>= start (- duration step))
          (peak-gain snip dur 1)  ;avoid large gain at end
          (peak-gain snip dur 0)))
    (setf snip (window snip gain step))
    (setf output
      (sim  output
        (at-abs start
          (cue snip))))))

;; wet/dry mix
(sum
  (mult mix (agc s speed finish))
  (mult (- 1 mix) s))


