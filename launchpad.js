const targetDeviceNames = ["Launchpad MK1", "Novation Launchpad MK1", "Launchpad"];
const dropTargets = document.querySelectorAll('td[data-drop]');
const tdNodes = document.querySelectorAll('td[data-id]');
const tdNodesMap = new Map();
const noteNumbers = [];
let targetMidiDevice = null;
let detectedDeviceName = null;


let midi = null; // Global MIDIAccess object
let audios = {}; // Object for storing id => audio bindings
let padsColors = {}; // Object for storing id => color bindings

// Novation Launchpad MK1 note mapping
// MIDI layout from actual hardware:
// Row 0 (bottom): notes 0-8
// Row 1: notes 16-24
// Row 2: notes 32-40
// Row 3: notes 48-56
// Row 4: notes 64-72
// Row 5: notes 80-88
// Row 6: notes 96-104
// Row 7 (top): notes 112-120
// Function buttons: notes 104-111

// Grid ID layout in HTML (visual):
// Row 1 (top): 81-89
// Row 2: 71-79
// Row 3: 61-69
// Row 4: 51-59
// Row 5: 41-49
// Row 6: 31-39
// Row 7: 21-29
// Row 8 (bottom): 11-19
// Function row: 91-99

// Maps incoming MIDI notes to grid IDs
function mapMidiNoteToGridId(midiNote) {
    // Function buttons: MIDI 104-111 → Grid 91-98
    if (midiNote >= 104 && midiNote <= 111) {
        return 91 + (midiNote - 104);
    }
    
    // Grid pads: 0-120 with 16-note spacing
    if (midiNote < 0 || midiNote > 120) {
        return null;
    }
    
    const midiRow = Math.floor(midiNote / 16);
    const midiCol = midiNote % 16;
    
    // Only valid columns are 0-8 (9 buttons per row)
    if (midiCol > 8) {
        return null;
    }
    
    // Flip vertically: MIDI row 0 (bottom) → Grid tens 8, MIDI row 7 (top) → Grid tens 1
    const gridTens = 8 - midiRow;
    const gridOnes = midiCol + 1;
    return gridTens * 10 + gridOnes;
}

// Maps grid IDs back to MIDI notes for sending colors
function mapGridIdToMidiNote(gridId) {
    // Function buttons: Grid 91-98 → MIDI 104-111
    if (gridId >= 91 && gridId <= 98) {
        return 104 + (gridId - 91);
    }
    
    // Grid pads (11-89)
    const gridTens = Math.floor(gridId / 10);
    const gridOnes = gridId % 10;
    
    // Only handle main grid (11-89)
    if (gridTens < 1 || gridTens > 8 || gridOnes < 1 || gridOnes > 9) {
        return null;
    }
    
    // Launchpad Mini: Grid tens 1-8 → MIDI rows 7-0 (flip vertically)
    const midiRow = 8 - gridTens;
    const midiCol = gridOnes - 1;
    return midiRow * 16 + midiCol;
}

// Colors - Launchpad Mini MK1 velocity-based colors
let padColorRed = 75;      // Red (Launchpad Mini standard)
let padColorGreen = 112;   // Green (Launchpad Mini standard)
let padColorBlue = 79;     // Blue (closest available)
let padColorPink = 107;    // Pink (closest available)
let padColorYellow = 127;  // Yellow (Launchpad Mini standard)
let padColorCyan = 78;     // Cyan (closest available)
let padColorOrange = 83;   // Orange (Launchpad Mini standard)
let padColorGray = 0;      // Off

let padChannelControlButtonStatic = 176;
let padChannelControlButtonStaticBlink = 177;
let padChannelControlButtonPulse = 178;
let padChannelStatic = 144;
let padChannelBlink = 145; // Will blink from static color to blink color
let padChannelPulse = 146;

let padLogoID = 99;
let padStopID = 19;


let colorMap = {
    [padColorRed]: 'red',
    [padColorGreen]: 'green',
    [padColorBlue]: 'blue',
    [padColorPink]: 'pink',
    [padColorYellow]: 'yellow',
    [padColorCyan]: 'cyan',
    [padColorOrange]: 'orange',
    [padColorGray]: 'gray',
};


const selectElement = document.getElementById("sampleSelect");
const closeButton = document.getElementById("close-button");
const preloadSamplesToggle = document.getElementById("preload-samples-toggle");
const centeredBox = document.querySelector(".centered-box");
const overlay = document.querySelector(".overlay");

function ShowOverlay() {
    centeredBox.style.display = "block";
    overlay.style.display = "block";
}

function HideOverlay() {
    centeredBox.style.display = "none";
    overlay.style.display = "none";
}

selectElement.addEventListener('change', (event) => {
    LoadSamples();
});

closeButton.addEventListener("click", function () {
    // Закрываем центрированный div и оверлей
    centeredBox.style.display = "none";
    overlay.style.display = "none";
});

dropTargets.forEach(function (dropTarget) {
    dropTarget.addEventListener('dragover', (e) => {
        e.preventDefault();

        dropTarget.classList.add('highlight');

        let dataDrop = dropTarget.getAttribute('data-drop');
        if (dataDrop !== 'true') {
            dropTarget.classList.add('highlight_wrong');
        }

    });

    dropTarget.addEventListener('dragleave', () => {
        dropTarget.classList.remove('highlight');
        dropTarget.classList.remove('highlight_wrong');
    });

    dropTarget.addEventListener('drop', (e) => {
        handleDrop(dropTarget, e);
    });
});

tdNodes.forEach(function (td) {
    let dataID = td.getAttribute('data-id')
    tdNodesMap.set(dataID, td);

    td.addEventListener('click', function () {
        Trigger(dataID);
    });
});

if (navigator.requestMIDIAccess) {
    navigator.requestMIDIAccess({sysex: true}).then(function (midiAccess) {
        midi = midiAccess; // save midi object to the global scope

        let midiOutputsIterator = midi.outputs.values();

        console.log('Available MIDI outputs:');

        for (let output = midiOutputsIterator.next(); output && !output.done; output = midiOutputsIterator.next()) {
            console.log(output.value.name);
            // Check if device name matches any of the target names
            for (let targetName of targetDeviceNames) {
                if (output.value.name.includes(targetName) || targetName.includes(output.value.name.split(' ')[0])) {
                    targetMidiDevice = output.value;
                    detectedDeviceName = output.value.name;
                    console.log('found', output.value.name);
                    break;
                }
            }
        }

        // midiAccess.outputs.forEach(function (output) {
        //     console.log(output.name, output.manufacturer, output.state);
        //     console.log(output);
        // });

        SetLogoColor(padColorCyan);
        SetStopColor(padColorRed);

        let statusDiv = document.querySelector('#status');

        if (targetMidiDevice === null) {
            statusDiv.innerHTML = 'MIDI-device not found';
            return;
        }
        statusDiv.innerHTML = 'MIDI-device: ' + targetMidiDevice.name;

        const rows = 8;
        const cols = 8;
        let startValue = 81;

        // walk through all buttons and turn off (main 8x8 grid: 11-89)
        for (let row = 0; row < rows; row++) {
            for (let col = 0; col < cols; col++) {
                let cell = startValue - row * 10 + col;
                const midiNote = mapGridIdToMidiNote(cell);
                if (midiNote !== null && midiNote >= 0 && midiNote <= 127) {
                    try {
                        targetMidiDevice.send([144, midiNote, padColorGray]);
                    } catch (e) {
                        console.error('Error sending MIDI to pad', cell, '(MIDI', midiNote, ')', e);
                    }
                }
            }
        }

        // Also initialize the right-side control buttons (89, 79, 69, 59, 49, 39, 29, 19)
        for (let row = 0; row < rows; row++) {
            let rightButtonId = 89 - (row * 10);
            const midiNote = mapGridIdToMidiNote(rightButtonId);
            if (midiNote !== null && midiNote >= 0 && midiNote <= 127) {
                try {
                    targetMidiDevice.send([144, midiNote, padColorGray]);
                } catch (e) {
                    console.error('Error sending MIDI to right button', rightButtonId, '(MIDI', midiNote, ')', e);
                }
            }
        }

        // Initialize function buttons (91-99)
        // Grid 91-98 map to MIDI 104-111
        // Grid 99 (logo) has no MIDI mapping
        for (let col = 91; col <= 99; col++) {
            const midiNote = mapGridIdToMidiNote(col);
            if (midiNote !== null && midiNote >= 0 && midiNote <= 127) {
                try {
                    targetMidiDevice.send([144, midiNote, padColorGray]);
                } catch (e) {
                    console.error('Error sending MIDI to function button', col, '(MIDI', midiNote, ')', e);
                }
            }
        }


        let inputs = midiAccess.inputs.values();
        for (let input = inputs.next(); input && !input.done; input = inputs.next()) {
            input.value.onmidimessage = function (event) {
                let type = event.data[0]; // Message type of MIDI event
                let noteNumber = event.data[1]; // Note number
                let velocity = event.data[2]; // 127 pressed, 0 released
                
                // Map MIDI note to grid ID
                let gridId = mapMidiNoteToGridId(noteNumber);
                
                if (velocity > 0) {
                    // Key pressed
                    console.log(`PRESSED - MIDI Note: ${noteNumber} → Grid ID: ${gridId}`);
                    if (gridId !== null && tdNodesMap.has(gridId.toString())) {
                        Trigger(gridId);
                    }
                } else {
                    // Key released
                    if (gridId !== null && tdNodesMap.has(gridId.toString())) {
                        TriggerRelease(gridId);
                    }
                }
            };
        }

    }).catch(function (error) {
        console.error('Error accessing MIDI:', error);
        let statusDiv = document.querySelector('#status');
        statusDiv.innerHTML = 'Error: Could not access MIDI devices. Please check browser permissions.';
    });
}

// on document ready and loaded
document.addEventListener('DOMContentLoaded', function () {
    LoadSamples()
});


function Trigger(id) {
    let td = tdNodesMap.get(id.toString());
    let dataAction = td.getAttribute('data-action');
    switch (dataAction) {
        case 'play':
            Play(td.getAttribute('data-url'), id);
            break;
        case 'empty':
            WrongButton(id);
            break;
        case 'up':
        case 'down':
        case 'left':
        case 'right':
            // Flash control buttons
            WrongButton(id);
            break;
        case 'stop':
            StopAll();
            break;
    }
}

function TriggerRelease(id) {
    let td = tdNodesMap.get(id.toString());
    let dataAction = td.getAttribute('data-action');
    switch (dataAction) {
        case 'empty':
            break;
    }
}

function Play(file, noteNumber) {
    let playAsync = document.querySelectorAll('input[id="play-async"]');
    if (!playAsync[0].checked) {
        StopAll();
    }

    // Check if audio for noteNumber exists
    if (audios[noteNumber]) {
        // If exists, stop it and remove event handler "ended"
        audios[noteNumber].pause();
        audios[noteNumber].currentTime = 0;
        audios[noteNumber].removeEventListener('ended', audioEndedHandler);
    }

    if (file !== '') {
        audios[noteNumber] = new Audio(file);

        // Create closure for passing noteNumber
        const endedHandlerWithNote = () => {
            audioEndedHandler(noteNumber);
        };

        // Add event handler "ended" for tracking end of playing
        audios[noteNumber].addEventListener('ended', endedHandlerWithNote);
        noteNumbers.push(noteNumber); // Add noteNumber to array noteNumbers

        const playPromise = audios[noteNumber].play();
        if (playPromise !== undefined) {
            playPromise
                .then(() => {
                    // Sound is playing successfully after user interaction
                })
                .catch(error => {
                    // Error play sound, for example, because of user permission
                    console.error('Error play sound', error);
                    WrongButton(noteNumber);
                });
        }
        let targetCell = tdNodesMap.get(noteNumber.toString());
        if (!padsColors[noteNumber]) {
            padsColors[noteNumber] = targetCell.style.backgroundColor;
        }
        SetColor(noteNumber, padColorCyan, padChannelPulse);
        targetCell.classList.add('pulsating-cyan');
    }
}

function WrongButton(noteNumber) {
    let targetCell = tdNodesMap.get(noteNumber.toString());
    let previousColor = targetCell.style.backgroundColor;
    Blink(noteNumber, padColorRed, padColorGray, 3);

    setTimeout(function () {
        let previousColorPad = findKeyByValue(previousColor, colorMap);
        targetCell.style.backgroundColor = previousColor;
        SetColor(noteNumber, previousColorPad);
    }, 400);
}

function Blink(noteNumber, color1, color2, count) {
    if (count === 0) {
        return;
    }

    SetColor(noteNumber, color1);
    setTimeout(function () {
        SetColor(noteNumber, color2);
        setTimeout(function () {
            Blink(noteNumber, color1, color2, count - 1);
        }, 50);
    }, 50);
}

function StopAll() {

    let disableButtons = document.querySelectorAll('input[id="disable-buttons"]');

    // Remove all noteNumbers from array and call SetColor for each
    while (noteNumbers.length > 0) {
        const noteNumber = noteNumbers.pop();

        let targetCell = tdNodesMap.get(noteNumber.toString());
        targetCell.classList.remove('pulsating-cyan');

        // stop audio and remove event handler "ended"
        audios[noteNumber].pause();
        audios[noteNumber].currentTime = 0;
        audios[noteNumber].removeEventListener('ended', audioEndedHandler);

        if (disableButtons[0].checked) {
            SetColor(noteNumber, padColorGray);
        } else {
            let previousColorPad = findKeyByValue(padsColors[noteNumber], colorMap);
            if (previousColorPad) {
                SetColor(noteNumber, previousColorPad);
            } else {
                SetColor(noteNumber, padColorOrange);
            }
        }
    }
}

// Handler for audio "ended" event
function audioEndedHandler(noteNumber) {
    let disableButtons = document.querySelectorAll('input[id="disable-buttons"]');

    if (disableButtons[0].checked) {
        SetColor(noteNumber, padColorGray);
    } else {
        let previousColorPad = findKeyByValue(padsColors[noteNumber], colorMap);
        if (previousColorPad) {
            SetColor(noteNumber, previousColorPad);
        } else {
            SetColor(noteNumber, padColorOrange);
        }
    }

    // Remove noteNumber from array noteNumbers
    const index = noteNumbers.indexOf(noteNumber);
    if (index !== -1) {
        noteNumbers.splice(index, 1);
    }
    let targetCell = tdNodesMap.get(noteNumber.toString());
    targetCell.classList.remove('pulsating-cyan');
}

async function SetColor(noteNumber, color, defaultChannel = padChannelStatic) {
    if (targetMidiDevice) {
        // Convert grid ID to MIDI note
        const midiNote = mapGridIdToMidiNote(noteNumber);
        if (midiNote !== null && midiNote >= 0 && midiNote <= 127) {
            try {
                // Launchpad Mini: function buttons (104-111) use channel 176, all others use channel 144
                let channel = (midiNote >= 104 && midiNote <= 111) ? 176 : 144;
                targetMidiDevice.send([channel, midiNote, color]);
            } catch (error) {
                console.error("Error sending MIDI to pad", noteNumber, "(MIDI", midiNote, ")", "with color", color, ":", error);
            }
        }
    }
    
    // check if cell node exists and update visual representation
    if (!tdNodesMap.has(noteNumber.toString())) {
        return;
    }

    let targetCell = tdNodesMap.get(noteNumber.toString());
    if (colorMap[color]) {
        targetCell.style.backgroundColor = colorMap[color];
    }
}

function SetLogoColor(color) {
    // Logo is Grid 99, which doesn't have a MIDI mapping in standard MK1 layout
    if (targetMidiDevice) {
        // Don't try to send MIDI for logo since it's not connected to hardware
    }
    let targetCell = tdNodesMap.get(padLogoID.toString());
    if (targetCell && colorMap[color]) {
        targetCell.style.backgroundColor = colorMap[color];
    }
}

function SetStopColor(color) {
    if (targetMidiDevice) {
        // Stop button is Grid 19 → convert to MIDI note
        const midiNote = mapGridIdToMidiNote(padStopID);
        if (midiNote !== null && midiNote >= 0 && midiNote <= 127) {
            try {
                targetMidiDevice.send([144, midiNote, color]);
            } catch (error) {
                console.error("Error sending MIDI to stop button:", error);
            }
        }
    }
    let targetCell = tdNodesMap.get(padStopID.toString());
    if (targetCell && colorMap[color]) {
        targetCell.style.backgroundColor = colorMap[color];
    }
}

function handleDrop(dropTarget, e) {
    e.preventDefault();
    dropTarget.classList.remove('highlight');
    dropTarget.classList.remove('highlight_wrong');
    let dataDrop = dropTarget.getAttribute('data-drop');
    if (dataDrop !== 'true') {
        return;
    }

    const files = e.dataTransfer.files;

    if (files.length > 0) {
        const fileName = files[0].name;
        const fileExtension = fileName.split('.').pop().toLowerCase();

        if (fileExtension === 'ogg' || fileExtension === 'wav' || fileExtension === 'mp3') {
            const base64DataUrl = URL.createObjectURL(files[0]);
            dropTarget.setAttribute('data-url', base64DataUrl);
            dropTarget.setAttribute('data-action', 'play');
            dropTargetID = dropTarget.getAttribute('data-id');
            SetColor(dropTargetID, padColorOrange);
            dropTarget.textContent = dropTargetID + ' ' + fileName;
        } else {
            alert(`File ${fileName} has wrong extension. Allowed extensions: ogg, wav, mp3`);
        }
        return;
    }

    // if not files
    console.log(e)
    const dataPlain = e.dataTransfer.getData('text/plain');
    if (dataPlain) {
        try {
            const data = JSON.parse(dataPlain);
            if (data) {
                if (!data.url) {
                    alert('This is not a sample file');
                    return;
                }

                dropTarget.setAttribute('data-url', data.url);
                dropTarget.setAttribute('data-action', 'play');
                dropTargetID = dropTarget.getAttribute('data-id');
                SetColor(dropTargetID, padColorOrange);
                dropTarget.textContent = dropTargetID + ' ' + data.text;
            }
        } catch (e) {
            // not json
            console.log(e)
            alert('This is not a sample file');
        }
    }

}

function findKeyByValue(value, obj) {
    for (const key in obj) {
        if (obj.hasOwnProperty(key) && obj[key] === value) {
            return key;
        }
    }
    return null; // return null if not found
}

let preloadAnimation = true;

function ClearTable() {
    // reset all cells in table 8x8
    for (let row = 0; row < 8; row++) {
        for (let col = 0; col < 8; col++) {
            const cell = 81 - row * 10 + col;
            SetColor(cell, padColorGray);
            let targetCell = tdNodesMap.get(cell.toString());
            if (targetCell) {
                targetCell.textContent = cell;
                targetCell.setAttribute('data-url', '');
                targetCell.setAttribute('data-action', 'empty');
            }
        }
    }
    
    // Also clear right-side control buttons
    for (let row = 0; row < 8; row++) {
        const rightButtonId = 89 - (row * 10);
        SetColor(rightButtonId, padColorGray);
        let targetCell = tdNodesMap.get(rightButtonId.toString());
        if (targetCell) {
            targetCell.setAttribute('data-action', 'empty');
        }
    }
}

async function Preloader() {
    try {
        const numbers = [63, 53, 43, 33, 34, 35, 36, 46, 56, 66, 65, 64];
        // const numbers = [63, 54, 45, 36, 27, 37, 47, 57, 67, 66, 55 ,44,33,22,32,42,52,62];

        while (preloadAnimation) {
            for (let i = 0; i < numbers.length; i++) {
                const number = numbers[i];
                await SetColor(number, padColorGreen);
                await new Promise(resolve => setTimeout(resolve, 50));
                setTimeout(function () {
                    SetColor(number, padColorOrange);
                }, 100);
                setTimeout(function () {
                    SetColor(number, padColorGray);
                }, 150);

            }
        }
        ClearTable();
    } catch (error) {
        console.error("Error:", error);
    }
}

async function fetchData(input) {
    try {
        const response = await fetch(input);
        if (!response.ok) {
            throw new Error('Error on fetch data');
        }
        const data = await response.json();
        return data;
    } catch (error) {
        console.error('Error on fetch data:', error);
        return [];
    }
}


async function LoadSamples() {
    let sampleValue = selectElement.value;

    ClearTable();

    if (sampleValue === 'no_selection') {
        return;
    }

    ShowOverlay();

    // we preload audio content, thus eliminating the delay in downloading when clicked

    const sampleData = await fetchData(sampleValue);
    const base64Results = await prepareSamples(sampleData);

    base64Results.forEach(({sample, urlData}) => {
        let targetCell = tdNodesMap.get(sample.id.toString());
        if (targetCell && urlData !== null) {
            targetCell.setAttribute('data-url', urlData);
            targetCell.setAttribute('data-action', 'play');
            targetCell.textContent = sample.id + ' ' + sample.name;
            if (sample.color) {
                let padColor = findKeyByValue(sample.color, colorMap);
                SetColor(sample.id, padColor);
            } else {
                SetColor(sample.id, padColorOrange);
            }
        }
    });
    // fake await for testing
    // await new Promise(resolve => setTimeout(resolve, 5000));
    HideOverlay();
}

async function prepareSamples(samples) {
    const base64Promises = samples.map(async (sample) => {
        try {
            // detect mime type
            let mimeType = 'audio/ogg';
            const fileExtension = sample.url.split('.').pop().toLowerCase();
            switch (fileExtension) {
                case 'wav':
                    mimeType = 'audio/wav';
                    break;
                case 'mp3':
                    mimeType = 'audio/mpeg';
                    break;
            }
            let urlData = sample.url;

            if (preloadSamplesToggle.checked) {
                const response = await fetch(sample.url);
                if (!response.ok) {
                    throw new Error('Error on fetch data');
                }
                const arrayBuffer = await response.arrayBuffer();
                let base64Data = arrayBufferToBase64(arrayBuffer);
                urlData = `data:${mimeType};base64,${base64Data}`;
            }
            return {sample, urlData: urlData};
        } catch (error) {
            console.error('Error on fetch data:', error);
            return {sample, urlData: null};
        }
    });

    return await Promise.all(base64Promises);
}

function arrayBufferToBase64(buffer, url) {
    let binary = '';
    const bytes = [].slice.call(new Uint8Array(buffer));
    bytes.forEach((b) => binary += String.fromCharCode(b));
    return window.btoa(binary);
}
